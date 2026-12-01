import {
  buildFakeImapServer,
  buildFakeWorkspaceOrmManager,
  type FakeAssociation,
} from 'src/engine/core-modules/messaging/__tests__/my-mail-trash-fakes.util';
import {
  MyMailThreadChangeOutcome,
  MyMailThreadChangeReason,
} from 'src/engine/core-modules/messaging/dtos/my-mail-thread-change.dto';
import { MyMailThreadsDeleteService } from 'src/engine/core-modules/messaging/services/my-mail-threads-delete.service';
import { MyMailThreadsRestoreService } from 'src/engine/core-modules/messaging/services/my-mail-threads-restore.service';
import { MyMailboxThreadDeleteService } from 'src/engine/core-modules/messaging/services/my-mailbox-thread-delete.service';
import { MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import {
  WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER,
  WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const ME = 'user-workspace-me';
const ALL_MAIL = '[Gmail]/All Mail';
const TRASH = '[Gmail]/Trash';
const ONE = '<one@example.com>';
const TWO = '<two@example.com>';

const OWN_CHANNELS = {
  messageChannelIds: ['channel-imap', 'channel-google'],
  ownHandles: new Set<string>(),
  channelByMessageChannelId: new Map([
    ['channel-imap', { provider: 'imap_smtp_caldav' }],
    ['channel-google', { provider: 'google' }],
  ]),
  connectedAccountIdByMessageChannelId: new Map([
    ['channel-imap', 'account-imap'],
    ['channel-google', 'account-google'],
  ]),
};

const association = (
  overrides: Partial<FakeAssociation> & Pick<FakeAssociation, 'id'>,
): FakeAssociation => ({
  messageId: `message-of-${overrides.id}`,
  messageThreadId: 'thread-1',
  messageChannelId: 'channel-imap',
  messageExternalId: `${ALL_MAIL}:10`,
  headerMessageId: ONE,
  deletedAt: null,
  wschatMailTrashLabels: null,
  wschatMailTrashExternalId: null,
  ...overrides,
});

type Folders = Parameters<typeof buildFakeImapServer>[0]['folders'];

const gmail = (folders: Folders, capabilities?: string[]) =>
  buildFakeImapServer({
    folders: { INBOX: {}, [ALL_MAIL]: {}, [TRASH]: {}, ...folders },
    specialUse: { INBOX: '\\Inbox', [ALL_MAIL]: '\\All', [TRASH]: '\\Trash' },
    isGmail: true,
    capabilities,
  });

type ImportedFolder = {
  messageChannelId: string;
  externalId: string;
  isSynced: boolean;
};

const setUp = ({
  rows,
  mailbox = gmail({}),
  isFieldActive = true,
  isMailboxUnreachable = false,
  importedFolders = [] as ImportedFolder[],
  importPolicy = 'ALL_FOLDERS',
  failingIds = new Set<string>(),
}: {
  rows: FakeAssociation[];
  mailbox?: ReturnType<typeof buildFakeImapServer>;
  isFieldActive?: boolean;
  isMailboxUnreachable?: boolean;
  importedFolders?: ImportedFolder[];
  importPolicy?: 'ALL_FOLDERS' | 'SELECTED_FOLDERS';
  failingIds?: Set<string>;
}) => {
  const { workspaceOrmManager, writes, readConditions } =
    buildFakeWorkspaceOrmManager(rows, failingIds);
  const workspaceCacheService = {
    getOrRecompute: jest.fn(async () => ({
      flatFieldMetadataMaps: {
        byUniversalIdentifier: isFieldActive
          ? {
              [WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER]: {
                isActive: true,
              },
              [WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER]: {
                isActive: true,
              },
            }
          : {},
      },
    })),
  };
  const myTimelineThreadsService = {
    findOwnMailChannels: jest.fn(async () => OWN_CHANNELS),
  };
  const imapClientProvider = {
    getClient: jest.fn(async () => {
      if (isMailboxUnreachable) {
        throw new Error('ECONNREFUSED');
      }

      return mailbox.client;
    }),
    closeClient: jest.fn(async () => undefined),
  };
  const messageFolderRepository = {
    find: jest.fn(async () => importedFolders),
  };
  const mailboxTrashService = new MyMailboxTrashService(
    imapClientProvider as never,
  );

  return {
    deleteService: new MyMailThreadsDeleteService(
      workspaceOrmManager as never,
      workspaceCacheService as never,
      myTimelineThreadsService as never,
      mailboxTrashService,
      new MyMailboxThreadDeleteService(mailboxTrashService),
      messageFolderRepository as never,
      {
        find: jest.fn(async () => [
          { id: 'channel-imap', messageFolderImportPolicy: importPolicy },
        ]),
      } as never,
    ),
    restoreService: new MyMailThreadsRestoreService(
      workspaceOrmManager as never,
      workspaceCacheService as never,
      myTimelineThreadsService as never,
      mailboxTrashService,
    ),
    writes,
    readConditions,
    imapClientProvider,
  };
};

const request = { userWorkspaceId: ME, workspaceId: WORKSPACE_ID };

const deleteInMailbox = (
  deleteService: MyMailThreadsDeleteService,
  messageThreadIds = ['thread-1'],
) =>
  deleteService.deleteThreads({
    ...request,
    messageThreadIds,
    alsoInMailbox: true,
  });

const restore = (
  restoreService: MyMailThreadsRestoreService,
  messageThreadIds = ['thread-1'],
) => restoreService.restoreThreads({ ...request, messageThreadIds });

const expectUntouched = (rows: FakeAssociation[]) =>
  expect(
    rows.every(
      ({ deletedAt, wschatMailTrashLabels, wschatMailTrashExternalId }) =>
        deletedAt === null &&
        wschatMailTrashLabels === null &&
        wschatMailTrashExternalId === null,
    ),
  ).toBe(true);

describe('«Почта» delete and restore', () => {
  describe('deleteMyMailThreads', () => {
    it('should touch only the caller own links, never a colleague one in the same thread', async () => {
      const rows = [
        association({ id: 'own' }),
        association({ id: 'colleague', messageChannelId: 'channel-colleague' }),
        association({ id: 'own-other-thread', messageThreadId: 'thread-2' }),
        association({
          id: 'colleague-only',
          messageThreadId: 'thread-colleague',
          messageChannelId: 'channel-colleague',
        }),
      ];
      const { deleteService, writes, imapClientProvider } = setUp({ rows });

      const changes = await deleteService.deleteThreads({
        ...request,
        messageThreadIds: ['thread-1', 'thread-colleague'],
        alsoInMailbox: false,
      });

      expect(changes).toEqual([
        {
          messageThreadId: 'thread-1',
          outcome: MyMailThreadChangeOutcome.DONE,
          reason: null,
        },
      ]);
      expect(rows.filter(({ deletedAt }) => deletedAt !== null)).toEqual([
        expect.objectContaining({ id: 'own' }),
      ]);
      expect(writes.flatMap(({ ids }) => ids)).toEqual(['own']);
      expect(imapClientProvider.getClient).not.toHaveBeenCalled();
    });

    it('should move Gmail messages by exact uids, keeping their labels and place in the trash', async () => {
      const rows = [
        association({ id: 'first' }),
        association({
          id: 'second',
          messageExternalId: `${ALL_MAIL}:12`,
          headerMessageId: TWO,
        }),
      ];
      const mailbox = gmail({
        [ALL_MAIL]: {
          10: { messageId: ONE, labels: ['\\Inbox', 'Work'] },
          11: { messageId: '<neighbour@example.com>', labels: ['\\Inbox'] },
          12: { messageId: TWO },
        },
      });
      const { deleteService, writes } = setUp({ rows, mailbox });

      const changes = await deleteInMailbox(deleteService);

      expect(changes[0].outcome).toBe(MyMailThreadChangeOutcome.DONE);
      expect(mailbox.server.moves).toEqual([
        { range: '10,12', from: ALL_MAIL, to: TRASH },
      ]);
      expect(mailbox.folderContents(ALL_MAIL)).toEqual({
        11: '<neighbour@example.com>',
      });
      expect(rows.find(({ id }) => id === 'first')).toMatchObject({
        wschatMailTrashLabels: ['\\Inbox', 'Work'],
        wschatMailTrashExternalId: `${TRASH}:100`,
        deletedAt: expect.any(Date),
      });
      expect(rows.find(({ id }) => id === 'second')).toMatchObject({
        wschatMailTrashLabels: [],
        wschatMailTrashExternalId: `${TRASH}:101`,
        deletedAt: expect.any(Date),
      });
      expect(
        writes
          .filter(({ kind }) => kind === 'update')
          .every(({ skipsEvents }) => skipsEvents),
      ).toBe(true);
    });

    it.each([
      ['MOVE', ['UIDPLUS']],
      ['UIDPLUS', ['MOVE']],
    ])(
      'should not touch the mailbox of a server without %s',
      async (_missing, capabilities) => {
        const rows = [association({ id: 'own' })];
        const mailbox = gmail(
          { [ALL_MAIL]: { 10: { messageId: ONE } } },
          capabilities,
        );
        const { deleteService } = setUp({ rows, mailbox });

        const changes = await deleteInMailbox(deleteService);

        expect(changes[0]).toMatchObject({
          outcome: MyMailThreadChangeOutcome.FAILED,
          reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
        });
        expect(mailbox.client.messageMove).not.toHaveBeenCalled();
        expectUntouched(rows);
      },
    );

    it.each([
      ['all folders', 'ALL_FOLDERS', false, true],
      ['selected folders, the trash selected', 'SELECTED_FOLDERS', true, true],
      [
        'selected folders, the trash not selected',
        'SELECTED_FOLDERS',
        false,
        false,
      ],
    ] as const)(
      'should check the trash against the folders the import reads (%s)',
      async (_case, importPolicy, isSynced, isRefused) => {
        const rows = [association({ id: 'own' })];
        const mailbox = gmail({ [ALL_MAIL]: { 10: { messageId: ONE } } });
        const { deleteService } = setUp({
          rows,
          mailbox,
          importPolicy,
          importedFolders: [
            {
              messageChannelId: 'channel-imap',
              externalId: `${TRASH}:4242`,
              isSynced,
            },
          ],
        });

        const changes = await deleteInMailbox(deleteService);

        if (isRefused) {
          expect(changes[0]).toMatchObject({
            outcome: MyMailThreadChangeOutcome.FAILED,
            reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
          });
          expect(mailbox.client.messageMove).not.toHaveBeenCalled();
          expectUntouched(rows);
        } else {
          expect(changes[0].outcome).toBe(MyMailThreadChangeOutcome.DONE);
        }
      },
    );

    it.each([
      ['another message took the uid', { messageId: '<other@example.com>' }],
      [
        'a message merely containing the id',
        { messageId: '<xone@example.com>.x' },
      ],
      ['the uid is empty', null],
    ])('should move nothing of the thread when %s', async (_case, atUid10) => {
      const rows = [
        association({
          id: 'in-place',
          messageExternalId: `${ALL_MAIL}:12`,
          headerMessageId: TWO,
        }),
        association({ id: 'moved-away' }),
      ];
      const allMail: Folders[string] = { 12: { messageId: TWO } };

      if (atUid10 !== null) {
        allMail[10] = atUid10;
      }
      const mailbox = gmail({ [ALL_MAIL]: allMail });
      const { deleteService } = setUp({ rows, mailbox });

      const changes = await deleteInMailbox(deleteService);

      expect(changes[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: MyMailThreadChangeReason.MESSAGE_MOVED_IN_MAILBOX,
      });
      expect(mailbox.client.messageMove).not.toHaveBeenCalled();
      expectUntouched(rows);
    });

    it('should refuse to touch the mailbox for a thread with a message without a real Message-ID', async () => {
      const rows = [
        association({ id: 'with-id' }),
        association({
          id: 'without-id',
          messageExternalId: `${ALL_MAIL}:11`,
          headerMessageId: '11',
        }),
      ];
      const mailbox = gmail({
        [ALL_MAIL]: { 10: { messageId: ONE }, 11: {} },
      });
      const { deleteService } = setUp({ rows, mailbox });

      expect((await deleteInMailbox(deleteService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
      });
      expect(mailbox.client.messageMove).not.toHaveBeenCalled();
      expectUntouched(rows);
    });

    it('should not take a uid missing from the answer map for moved when it is still in its folder', async () => {
      const rows = [
        association({ id: 'moved' }),
        association({
          id: 'kept',
          messageExternalId: `${ALL_MAIL}:12`,
          headerMessageId: TWO,
        }),
      ];
      const mailbox = gmail({
        [ALL_MAIL]: {
          10: { messageId: ONE, labels: ['Work'] },
          12: { messageId: TWO, labels: ['Home'] },
        },
      });

      mailbox.server.keptUids.add(12);
      const { deleteService } = setUp({ rows, mailbox });

      expect((await deleteInMailbox(deleteService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: MyMailThreadChangeReason.MAILBOX_MOVE_FAILED,
      });
      expect(rows.find(({ id }) => id === 'moved')).toMatchObject({
        wschatMailTrashLabels: ['Work'],
        wschatMailTrashExternalId: `${TRASH}:100`,
        deletedAt: expect.any(Date),
      });
      expect(rows.find(({ id }) => id === 'kept')).toMatchObject({
        wschatMailTrashLabels: null,
        wschatMailTrashExternalId: null,
        deletedAt: null,
      });
    });

    it('should find in the trash a moved uid missing from the answer map', async () => {
      const rows = [association({ id: 'own' })];
      const mailbox = gmail({ [ALL_MAIL]: { 10: { messageId: ONE } } });

      mailbox.server.unmappedUids.add(10);
      const { deleteService } = setUp({ rows, mailbox });

      expect((await deleteInMailbox(deleteService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(rows[0].wschatMailTrashExternalId).toBe(`${TRASH}:100`);
    });

    it('should find the place in the trash when the answer has no uid map', async () => {
      const rows = [association({ id: 'own' })];
      const mailbox = gmail({
        [ALL_MAIL]: { 10: { messageId: ONE } },
        [TRASH]: { 7: { messageId: '<xone@example.com>' } },
      });

      mailbox.server.omitUidMap = true;
      const { deleteService } = setUp({ rows, mailbox });

      expect((await deleteInMailbox(deleteService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(rows[0].wschatMailTrashExternalId).toBe(`${TRASH}:100`);
    });

    it('should finish the bookkeeping of a move whose answer was lost on a live connection', async () => {
      const rows = [association({ id: 'own' })];
      const mailbox = gmail({ [ALL_MAIL]: { 10: { messageId: ONE } } });

      mailbox.server.loseMoveAnswer = true;
      const { deleteService } = setUp({ rows, mailbox });

      expect((await deleteInMailbox(deleteService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(rows[0]).toMatchObject({
        wschatMailTrashExternalId: `${TRASH}:100`,
        deletedAt: expect.any(Date),
      });
    });

    it('should keep the labels when the link breaks after the move, and finish on the next attempt', async () => {
      const rows = [association({ id: 'own' })];
      const mailbox = gmail({
        [ALL_MAIL]: { 10: { messageId: ONE, labels: ['Work'] } },
      });

      mailbox.server.dropConnectionAfterMove = true;
      const first = setUp({ rows, mailbox });

      expect((await deleteInMailbox(first.deleteService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
      });
      expect(rows[0]).toMatchObject({
        wschatMailTrashLabels: ['Work'],
        deletedAt: null,
      });

      mailbox.server.dropConnectionAfterMove = false;
      mailbox.client.usable = true;
      const second = setUp({ rows, mailbox });

      expect((await deleteInMailbox(second.deleteService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(mailbox.server.moves).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        wschatMailTrashLabels: ['Work'],
        wschatMailTrashExternalId: `${TRASH}:100`,
        deletedAt: expect.any(Date),
      });
    });

    it.each([
      [
        'the mailbox has no trash',
        () =>
          buildFakeImapServer({
            folders: { INBOX: { 10: { messageId: ONE } } },
          }),
        MyMailThreadChangeReason.MAILBOX_TRASH_NOT_FOUND,
        false,
      ],
      [
        'the move is refused',
        () => {
          const mailbox = gmail({ [ALL_MAIL]: { 10: { messageId: ONE } } });

          mailbox.server.refuseMoveTo.add(TRASH);

          return mailbox;
        },
        MyMailThreadChangeReason.MAILBOX_MOVE_FAILED,
        false,
      ],
      [
        'the mailbox cannot be reached',
        () => gmail({}),
        MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
        true,
      ],
    ])(
      'should change nothing in the CRM when %s',
      async (_case, buildMailbox, reason, isMailboxUnreachable) => {
        const mailbox = buildMailbox();
        const rows = [
          association({
            id: 'own',
            messageExternalId: mailbox.client.capabilities.has('X-GM-EXT-1')
              ? `${ALL_MAIL}:10`
              : 'INBOX:10',
          }),
          association({
            id: 'own-other-mailbox',
            messageChannelId: 'channel-google',
          }),
        ];
        const { deleteService } = setUp({
          rows,
          mailbox,
          isMailboxUnreachable,
        });

        expect(await deleteInMailbox(deleteService)).toEqual([
          {
            messageThreadId: 'thread-1',
            outcome: MyMailThreadChangeOutcome.FAILED,
            reason,
          },
        ]);
        expectUntouched(rows);
      },
    );

    it('should delete only in the CRM a message of a mailbox that is not IMAP', async () => {
      const rows = [
        association({ id: 'google', messageChannelId: 'channel-google' }),
      ];
      const { deleteService, imapClientProvider } = setUp({ rows });

      expect((await deleteInMailbox(deleteService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.CRM_ONLY,
        reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
      });
      expect(rows[0].deletedAt).toEqual(expect.any(Date));
      expect(imapClientProvider.getClient).not.toHaveBeenCalled();
    });

    it('should answer for every thread when one of them breaks', async () => {
      const rows = [
        association({ id: 'broken' }),
        association({ id: 'fine', messageThreadId: 'thread-2' }),
      ];
      const { deleteService } = setUp({
        rows,
        failingIds: new Set(['broken']),
      });

      const changes = await deleteService.deleteThreads({
        ...request,
        messageThreadIds: ['thread-1', 'thread-2'],
        alsoInMailbox: false,
      });

      expect(changes).toEqual([
        {
          messageThreadId: 'thread-1',
          outcome: MyMailThreadChangeOutcome.FAILED,
          reason: null,
        },
        {
          messageThreadId: 'thread-2',
          outcome: MyMailThreadChangeOutcome.DONE,
          reason: null,
        },
      ]);
    });

    it('should refuse the mailbox variant before the fields exist, touching nothing', async () => {
      const rows = [association({ id: 'own' })];
      const { deleteService, writes, imapClientProvider } = setUp({
        rows,
        isFieldActive: false,
      });

      await expect(deleteInMailbox(deleteService)).rejects.toThrow(
        'not available',
      );
      expect(writes).toEqual([]);
      expect(imapClientProvider.getClient).not.toHaveBeenCalled();
    });
  });

  describe('restoreMyMailThreads', () => {
    const deletedAt = new Date('2026-12-01T10:00:00Z');
    const inTrash = (overrides: Partial<FakeAssociation> = {}) =>
      association({
        id: 'own',
        deletedAt,
        wschatMailTrashLabels: [],
        ...overrides,
      });

    it('should restore a link deleted only in the CRM without asking the mailbox', async () => {
      const rows = [
        association({ id: 'own', deletedAt }),
        association({
          id: 'colleague',
          messageChannelId: 'channel-colleague',
          deletedAt,
        }),
      ];
      const { restoreService, imapClientProvider } = setUp({ rows });

      expect((await restore(restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(rows.find(({ id }) => id === 'own')?.deletedAt).toBeNull();
      expect(rows.find(({ id }) => id === 'colleague')?.deletedAt).toBe(
        deletedAt,
      );
      expect(imapClientProvider.getClient).not.toHaveBeenCalled();
    });

    it('should bring a Gmail message back from its recorded place with its new uid and labels', async () => {
      const rows = [
        inTrash({
          wschatMailTrashLabels: ['\\Inbox', 'Work'],
          wschatMailTrashExternalId: `${TRASH}:5`,
        }),
      ];
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
      const { restoreService } = setUp({ rows, mailbox });

      expect((await restore(restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(mailbox.folderContents(TRASH)).toEqual({});
      expect(mailbox.folderContents(ALL_MAIL)).toEqual({ 100: ONE });
      expect(mailbox.labelsOf(ALL_MAIL, 100)).toEqual(['\\Inbox', 'Work']);
      expect(rows[0]).toMatchObject({
        messageExternalId: `${ALL_MAIL}:100`,
        wschatMailTrashLabels: null,
        wschatMailTrashExternalId: null,
        deletedAt: null,
      });
    });

    it('should look for the exact Message-ID when the recorded uid holds another message, and move only the newest match', async () => {
      const rows = [inTrash({ wschatMailTrashExternalId: `${TRASH}:5` })];
      const mailbox = gmail({
        [TRASH]: {
          5: { messageId: '<other@example.com>' },
          6: { messageId: '<xone@example.com>' },
          7: { messageId: ONE },
          8: { messageId: ONE },
        },
      });
      const { restoreService } = setUp({ rows, mailbox });

      expect((await restore(restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(mailbox.server.moves).toEqual([
        { range: '8', from: TRASH, to: ALL_MAIL },
      ]);
      expect(mailbox.folderContents(TRASH)).toEqual({
        5: '<other@example.com>',
        6: '<xone@example.com>',
        7: ONE,
      });
    });

    it('should fall back to the inbox when Gmail refuses a move into All Mail', async () => {
      const rows = [inTrash()];
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });

      mailbox.server.refuseMoveTo.add(ALL_MAIL);
      mailbox.server.alsoShownIn.INBOX = ALL_MAIL;
      const { restoreService } = setUp({ rows, mailbox });

      expect((await restore(restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(mailbox.server.moves.map(({ to }) => to)).toEqual(['INBOX']);
      expect(rows[0].messageExternalId).toBe(`${ALL_MAIL}:101`);
    });

    it('should put back every label Gmail accepts when it refuses one', async () => {
      const rows = [
        inTrash({ wschatMailTrashLabels: ['\\Inbox', '\\Sent', 'Work'] }),
      ];
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });

      mailbox.server.refusedLabels.add('\\Sent');
      const { restoreService } = setUp({ rows, mailbox });

      await restore(restoreService);

      expect(mailbox.labelsOf(ALL_MAIL, 100)).toEqual(['\\Inbox', 'Work']);
    });

    it('should only take the new uid of a message already put back in the mail app', async () => {
      const rows = [inTrash({ wschatMailTrashLabels: ['Work'] })];
      const mailbox = gmail({ [ALL_MAIL]: { 30: { messageId: ONE } } });
      const { restoreService } = setUp({ rows, mailbox });

      expect((await restore(restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(mailbox.server.moves).toEqual([]);
      expect(rows[0]).toMatchObject({
        messageExternalId: `${ALL_MAIL}:30`,
        deletedAt: null,
      });
    });

    it.each([
      [
        'found nowhere',
        ONE,
        gmail({ [TRASH]: { 6: { messageId: '<xone@example.com>' } } }),
      ],
      [
        'without a Message-ID or a recorded place',
        '10',
        gmail({ [TRASH]: { 5: {} } }),
      ],
    ])(
      'should restore in the CRM as it is a message %s, and say so',
      async (_case, headerMessageId, mailbox) => {
        const rows = [inTrash({ headerMessageId })];
        const { restoreService } = setUp({ rows, mailbox });

        expect((await restore(restoreService))[0]).toMatchObject({
          outcome: MyMailThreadChangeOutcome.CRM_ONLY,
          reason: MyMailThreadChangeReason.MESSAGE_GONE_FROM_MAILBOX,
        });
        expect(mailbox.client.messageMove).not.toHaveBeenCalled();
        expect(rows[0]).toMatchObject({
          messageExternalId: `${ALL_MAIL}:10`,
          wschatMailTrashLabels: null,
          deletedAt: null,
        });
      },
    );

    it('should restore in the CRM only and ask for the mail app when the server cannot move any more', async () => {
      const rows = [inTrash()];
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } }, [
        'UIDPLUS',
      ]);
      const { restoreService } = setUp({ rows, mailbox });

      expect((await restore(restoreService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.CRM_ONLY,
        reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
      });
      expect(mailbox.client.messageMove).not.toHaveBeenCalled();
      expect(rows[0].deletedAt).toBeNull();
    });

    it('should put the labels back on a retry when the first return was cut off before them', async () => {
      const rows = [inTrash({ wschatMailTrashLabels: ['\\Inbox', 'Work'] })];
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });

      mailbox.server.dropConnectionOnLabels = true;
      const first = setUp({ rows, mailbox });

      expect((await restore(first.restoreService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
      });
      expect(mailbox.folderContents(ALL_MAIL)).toEqual({ 100: ONE });
      expect(rows[0]).toMatchObject({
        wschatMailTrashLabels: ['\\Inbox', 'Work'],
        deletedAt,
      });

      mailbox.server.dropConnectionOnLabels = false;
      mailbox.client.usable = true;
      const second = setUp({ rows, mailbox });

      expect((await restore(second.restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(mailbox.server.moves).toHaveLength(1);
      expect(mailbox.labelsOf(ALL_MAIL, 100)).toEqual(['\\Inbox', 'Work']);
      expect(rows[0]).toMatchObject({
        messageExternalId: `${ALL_MAIL}:100`,
        wschatMailTrashLabels: null,
        deletedAt: null,
      });
    });

    it('should destroy the deleted twin of a link the import already brought back', async () => {
      const rows = [
        inTrash({ id: 'deleted', messageId: 'message-1' }),
        association({
          id: 'reimported',
          messageId: 'message-1',
          messageExternalId: `${ALL_MAIL}:40`,
        }),
      ];
      const { restoreService, imapClientProvider } = setUp({ rows });

      expect((await restore(restoreService))[0].outcome).toBe(
        MyMailThreadChangeOutcome.DONE,
      );
      expect(rows.map(({ id }) => id)).toEqual(['reimported']);
      expect(imapClientProvider.getClient).not.toHaveBeenCalled();
    });

    it('should leave the link in the trash when the mailbox cannot be reached', async () => {
      const rows = [inTrash()];
      const { restoreService } = setUp({ rows, isMailboxUnreachable: true });

      expect((await restore(restoreService))[0]).toMatchObject({
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
      });
      expect(rows[0].deletedAt).toBe(deletedAt);
    });

    it('should answer for every thread when one of them breaks', async () => {
      const rows = [
        association({ id: 'broken', deletedAt }),
        association({ id: 'fine', messageThreadId: 'thread-2', deletedAt }),
      ];
      const { restoreService } = setUp({
        rows,
        failingIds: new Set(['broken']),
      });

      expect(
        (await restore(restoreService, ['thread-1', 'thread-2'])).map(
          ({ outcome }) => outcome,
        ),
      ).toEqual([
        MyMailThreadChangeOutcome.FAILED,
        MyMailThreadChangeOutcome.DONE,
      ]);
    });

    it('should never read or write the trash columns before the fields exist', async () => {
      const rows = [association({ id: 'own', deletedAt })];
      const { restoreService, writes, readConditions } = setUp({
        rows,
        isFieldActive: false,
      });

      await restore(restoreService);

      expect(rows[0].deletedAt).toBeNull();
      expect(
        readConditions.some((condition) =>
          condition.includes('wschatMailTrash'),
        ),
      ).toBe(false);
      expect(writes.some(({ kind }) => kind === 'update')).toBe(false);
    });
  });
});
