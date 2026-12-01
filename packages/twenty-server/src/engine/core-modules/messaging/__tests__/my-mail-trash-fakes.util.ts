import { isDefined } from 'twenty-shared/utils';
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
  direction?: 'INCOMING' | 'OUTGOING';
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

            const isIn = (key: string, value: unknown) =>
              parameters[key] === undefined ||
              (parameters[key] as unknown[]).includes(value);

            return rows
              .filter(
                (row) =>
                  isIn('messageThreadIds', row.messageThreadId) &&
                  isIn('ownChannelIds', row.messageChannelId) &&
                  isIn('messageIds', row.messageId) &&
                  isIn('headerMessageIds', row.headerMessageId) &&
                  (parameters.messageChannelId === undefined ||
                    parameters.messageChannelId === row.messageChannelId) &&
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
  uidValidity = {},
  noselect = [],
}: {
  folders: FakeFolders;
  specialUse?: Record<string, string>;
  isGmail?: boolean;
  capabilities?: string[];
  uidValidity?: Record<string, number>;
  // Listed with \Noselect (a namespace placeholder that cannot be opened)
  noselect?: string[];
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
  const uidNextOf = new Map(
    [...mailboxes].map(([path, messages]) => [
      path,
      Math.max(0, ...messages.keys()) + 1,
    ]),
  );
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
    uidValidity: { ...uidValidity } as Record<string, number>,
    // Every command that changes the mailbox, by name
    changes: [] as string[],
    fetches: [] as { path: string; range: string }[],
    // A fetch in this folder breaks the connection
    dropConnectionOnFetchIn: new Set<string>(),
    // A SELECT of these folders is refused on a living connection (not "mailbox not found")
    refuseSelectOf: new Set<string>(),
    // A fetch in this folder closes the connection and answers nothing, as imapflow does
    closeSilentlyOnFetchIn: new Set<string>(),
    // A search in these folders answers false on a living connection
    failSearchIn: new Set<string>(),
    // A server whose header search finds nothing at all
    headerSearchBroken: false,
    // A FETCH in this folder is refused (NO) on a living connection
    refuseFetchIn: new Set<string>(),
    searches: [] as { path: string }[],
  };

  // A list, "a:b" or "a:*" ("*" is the highest uid; "a:*" above it still answers that uid)
  const uidsOf = (range: string, existing: number[] = []) =>
    range.split(',').flatMap((part) => {
      if (!part.includes(':')) {
        return [Number(part)];
      }
      const [from, to] = part.split(':');
      const highest = Math.max(0, ...existing);
      const low = Number(from);
      const high = to === '*' ? highest : Number(to);

      return existing.filter(
        (uid) =>
          (uid >= Math.min(low, high) && uid <= Math.max(low, high)) ||
          (to === '*' && uid === highest),
      );
    });
  const insert = (path: string, message: FakeImapMessage) => {
    const uid = nextUid++;

    mailboxes.get(path)?.set(uid, message);
    uidNextOf.set(path, uid + 1);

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
        flags: new Set(noselect.includes(path) ? ['\\Noselect'] : []),
      })),
    getMailboxLock: async (path: string) => {
      if (!client.usable) {
        throw new Error('Connection not available');
      }
      if (!mailboxes.has(path)) {
        throw Object.assign(new Error('Mailbox does not exist'), {
          responseStatus: 'NO',
          serverResponseCode: 'NONEXISTENT',
        });
      }
      if (server.refuseSelectOf.has(path)) {
        throw Object.assign(new Error('Server busy'), {
          responseStatus: 'NO',
          responseText: 'Server busy, try again later',
        });
      }
      selected = path;

      return { release: () => undefined };
    },
    status: jest.fn(async (path: string) => {
      if (!client.usable || !mailboxes.has(path)) {
        throw new Error('Status failed');
      }

      return {
        path,
        uidValidity: BigInt(server.uidValidity[path] ?? 1),
        uidNext: uidNextOf.get(path),
      };
    }),
    fetch: async function* (range: string) {
      server.fetches.push({ path: selected as string, range });
      if (server.dropConnectionOnFetchIn.has(selected as string)) {
        client.usable = false;
        throw new Error('Connection closed');
      }
      if (server.refuseFetchIn.has(selected as string)) {
        throw Object.assign(new Error('Command failed'), {
          responseStatus: 'NO',
        });
      }
      if (server.closeSilentlyOnFetchIn.has(selected as string)) {
        client.usable = false;

        return;
      }
      for (const uid of uidsOf(range, [...current().keys()])) {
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
      server.changes.push('messageMove');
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
    search: async ({
      header,
      uid,
    }: {
      header?: Record<string, string>;
      uid?: string;
    }) => {
      server.searches.push({ path: selected as string });
      if (server.failSearchIn.has(selected as string)) {
        return false;
      }
      if (isDefined(header) && server.headerSearchBroken) {
        return [];
      }
      const inRange = isDefined(uid)
        ? new Set(uidsOf(uid, [...current().keys()]))
        : null;

      return [...current().entries()]
        .filter(
          ([messageUid, message]) =>
            (!isDefined(header) ||
              (message.messageId ?? '').includes(header['Message-ID'])) &&
            (inRange === null || inRange.has(messageUid)),
        )
        .map(([messageUid]) => messageUid);
    },
    messageFlagsRemove: jest.fn(async () => {
      server.changes.push('messageFlagsRemove');

      return true;
    }),
    messageFlagsSet: jest.fn(async () => {
      server.changes.push('messageFlagsSet');

      return true;
    }),
    messageDelete: jest.fn(async () => {
      server.changes.push('messageDelete');

      return true;
    }),
    messageFlagsAdd: async (range: string, labels: string[]) => {
      server.changes.push('messageFlagsAdd');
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

  // A message arriving in a folder as the mail app would put it there
  const deliver = (path: string, messageId?: string) =>
    insert(path, { messageId, labels: new Set() });
  // A message expunged for good, as emptying the trash does
  const expunge = (path: string, uid: number) =>
    mailboxes.get(path)?.delete(uid);

  return { client, server, folderContents, labelsOf, deliver, expunge };
};
