import { FindOperator } from 'typeorm';

export type FakeAssociation = {
  id: string;
  messageId: string;
  messageThreadId: string;
  messageChannelId: string;
  messageExternalId: string | null;
  headerMessageId: string | null;
  deletedAt: Date | null;
  wschatMailTrashLabels: string[] | null;
  wschatMailTrashExternalId: string | null;
};

export type RecordedWrite = {
  kind: 'softDelete' | 'restore' | 'delete' | 'update';
  ids: string[];
  values?: Record<string, unknown>;
  skipsEvents: boolean;
};

const matches = (
  row: Record<string, unknown>,
  where: Record<string, unknown>,
) =>
  Object.entries(where).every(([key, expected]) =>
    expected instanceof FindOperator
      ? (expected.value as unknown[]).includes(row[key])
      : row[key] === expected,
  );

// Evaluates the conditions findOwnThreadAssociations sets and the writes' criteria, like the database would
export const buildFakeWorkspaceOrmManager = (
  rows: FakeAssociation[],
  // A write touching one of these ids fails, as a broken database write would
  failingIds: Set<string> = new Set(),
) => {
  const writes: RecordedWrite[] = [];
  const readConditions: string[] = [];

  const repository = (skipsEvents: boolean) => {
    const apply =
      (kind: RecordedWrite['kind'], change: (row: FakeAssociation) => void) =>
      async (
        criteria: Record<string, unknown>,
        values?: Record<string, unknown>,
      ) => {
        const touched = rows.filter((row) => matches(row, criteria));

        if (touched.some(({ id }) => failingIds.has(id))) {
          throw new Error('Write failed');
        }

        writes.push({
          kind,
          ids: touched.map(({ id }) => id),
          ...(values ? { values } : {}),
          skipsEvents,
        });
        touched.forEach((row) => {
          change(row);
          if (values) {
            Object.assign(row, values);
          }
        });
        if (kind === 'delete') {
          for (const row of touched) {
            rows.splice(rows.indexOf(row), 1);
          }
        }
      };

    return {
      createQueryBuilder: () => {
        const conditions: string[] = [];
        const parameters: Record<string, unknown> = {};
        let selectsTrashLabels = false;
        const builder = {
          withDeleted: () => builder,
          select: () => builder,
          innerJoin: () => builder,
          addSelect: (expression: string) => {
            selectsTrashLabels ||= expression.includes('wschatMailTrash');
            readConditions.push(expression);

            return builder;
          },
          andWhere: (condition: string, values?: Record<string, unknown>) => {
            conditions.push(condition);
            readConditions.push(condition);
            Object.assign(parameters, values ?? {});

            return builder;
          },
          getRawMany: async () => {
            const isTrashed = conditions.some((condition) =>
              condition.includes('"association"."deletedAt" IS NOT NULL'),
            );

            return rows
              .filter(
                (row) =>
                  (parameters.messageThreadIds as string[]).includes(
                    row.messageThreadId,
                  ) &&
                  (parameters.ownChannelIds as string[]).includes(
                    row.messageChannelId,
                  ) &&
                  (row.deletedAt !== null) === isTrashed,
              )
              .map(
                ({
                  wschatMailTrashLabels,
                  wschatMailTrashExternalId,
                  ...row
                }) => ({
                  ...row,
                  ...(selectsTrashLabels
                    ? {
                        trashLabels: wschatMailTrashLabels,
                        trashExternalId: wschatMailTrashExternalId,
                      }
                    : {}),
                }),
              );
          },
        };

        return builder;
      },
      softDelete: apply('softDelete', (row) => {
        row.deletedAt = new Date();
      }),
      restore: apply('restore', (row) => {
        row.deletedAt = null;
      }),
      delete: apply('delete', () => undefined),
      update: apply('update', () => undefined),
    };
  };

  const workspaceOrmManager = {
    executeInWorkspaceContext: jest.fn(async (callback: () => unknown) =>
      callback(),
    ),
    getRepositoryWithoutPermissionChecks: jest.fn(
      (_name: string, options?: { shouldSkipEventEmission?: boolean }) =>
        repository(options?.shouldSkipEventEmission === true),
    ),
  };

  return { workspaceOrmManager, writes, readConditions };
};

type FakeImapMessage = { messageId?: string; labels: Set<string> };

type FakeFolders = Record<
  string,
  Record<number, { messageId?: string; labels?: string[] }>
>;

// A mailbox as imapflow sees it: folders of uid -> message, uids never reused. Header search matches
// substrings, as IMAP SEARCH HEADER does
export const buildFakeImapServer = ({
  folders,
  specialUse = {},
  isGmail = false,
  capabilities = ['MOVE', 'UIDPLUS'],
}: {
  folders: FakeFolders;
  specialUse?: Record<string, string>;
  isGmail?: boolean;
  capabilities?: string[];
}) => {
  const mailboxes = new Map<string, Map<number, FakeImapMessage>>(
    Object.entries(folders).map(([path, messages]) => [
      path,
      new Map(
        Object.entries(messages).map(([uid, message]) => [
          Number(uid),
          { messageId: message.messageId, labels: new Set(message.labels) },
        ]),
      ),
    ]),
  );
  let nextUid = 100;
  let selected: string | null = null;
  const server = {
    refuseMoveTo: new Set<string>(),
    // The move happens, then the link breaks before the answer
    dropConnectionAfterMove: false,
    // The move happens, the answer is lost (imapflow then says false)
    loseMoveAnswer: false,
    // The move happens, the answer carries no COPYUID
    omitUidMap: false,
    // These uids move but are missing from the answer's map
    unmappedUids: new Set<number>(),
    // These uids are silently left in place, the answer still says OK
    keptUids: new Set<number>(),
    // The link breaks on the first label STORE
    dropConnectionOnLabels: false,
    // Gmail answers NO to the whole STORE when one label cannot be set
    refusedLabels: new Set<string>(),
    // Gmail shows a message moved to the inbox in "All Mail" as well
    alsoShownIn: {} as Record<string, string>,
    moves: [] as { range: string; from: string; to: string }[],
  };

  const uidsOf = (range: string) => range.split(',').map(Number);
  const insert = (path: string, message: FakeImapMessage) => {
    const uid = nextUid++;

    mailboxes.get(path)?.set(uid, message);

    return uid;
  };
  const current = () =>
    mailboxes.get(selected as string) as Map<number, FakeImapMessage>;

  const client = {
    capabilities: new Set([
      ...capabilities,
      ...(isGmail ? ['X-GM-EXT-1'] : []),
    ]),
    enabled: new Set<string>(),
    usable: true,
    list: async () =>
      [...mailboxes.keys()].map((path) => ({
        path,
        name: path.split('/').pop() as string,
        specialUse: specialUse[path],
      })),
    getMailboxLock: async (path: string) => {
      if (!client.usable) {
        throw new Error('Connection not available');
      }
      if (!mailboxes.has(path)) {
        throw new Error('Mailbox does not exist');
      }
      selected = path;

      return { release: () => undefined };
    },
    fetch: async function* (range: string) {
      for (const uid of uidsOf(range)) {
        const message = current().get(uid);

        if (message) {
          yield {
            uid,
            labels: new Set(message.labels),
            envelope: { messageId: message.messageId },
          };
        }
      }
    },
    messageMove: jest.fn(async (range: string, destination: string) => {
      if (server.refuseMoveTo.has(destination) || !mailboxes.has(destination)) {
        return false;
      }
      const source = current();
      const uidMap = new Map<number, number>();

      server.moves.push({ range, from: selected as string, to: destination });
      for (const uid of uidsOf(range)) {
        const message = source.get(uid);

        if (!message || server.keptUids.has(uid)) {
          continue;
        }
        source.delete(uid);
        if (isGmail && destination === '[Gmail]/Trash') {
          message.labels.clear();
        }
        const newUid = insert(destination, message);

        if (!server.unmappedUids.has(uid)) {
          uidMap.set(uid, newUid);
        }
        const alsoIn = server.alsoShownIn[destination];

        if (alsoIn) {
          insert(alsoIn, { ...message, labels: new Set(message.labels) });
        }
      }

      if (server.dropConnectionAfterMove) {
        client.usable = false;
        throw new Error('Connection closed');
      }
      if (server.loseMoveAnswer) {
        return false;
      }

      return {
        path: selected,
        destination,
        ...(server.omitUidMap ? {} : { uidMap }),
      };
    }),
    search: async ({ header }: { header: Record<string, string> }) =>
      [...current().entries()]
        .filter(([, message]) =>
          (message.messageId ?? '').includes(header['Message-ID']),
        )
        .map(([uid]) => uid),
    messageFlagsAdd: async (range: string, labels: string[]) => {
      if (server.dropConnectionOnLabels) {
        client.usable = false;
        throw new Error('Connection closed');
      }
      if (labels.some((label) => server.refusedLabels.has(label))) {
        return false;
      }
      for (const uid of uidsOf(range)) {
        labels.forEach((label) => current().get(uid)?.labels.add(label));
      }

      return true;
    },
  };

  const folderContents = (path: string) =>
    Object.fromEntries(
      [...(mailboxes.get(path) ?? new Map()).entries()].map(
        ([uid, message]) => [uid, message.messageId ?? null],
      ),
    );
  const labelsOf = (path: string, uid: number) => [
    ...(mailboxes.get(path)?.get(uid)?.labels ?? []),
  ];

  return { client, server, folderContents, labelsOf };
};
