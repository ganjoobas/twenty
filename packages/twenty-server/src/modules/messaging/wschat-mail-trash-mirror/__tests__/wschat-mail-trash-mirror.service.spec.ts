import {
  buildFakeImapServer,
  buildFakeWorkspaceOrmManager,
  type FakeAssociation,
} from 'src/engine/core-modules/messaging/__tests__/my-mail-trash-fakes.util';
import { MyMailThreadsRestoreService } from 'src/engine/core-modules/messaging/services/my-mail-threads-restore.service';
import { MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import {
  WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER,
  WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { enqueueWschatMailCategories } from 'src/modules/messaging/wschat-mail-categories/utils/enqueue-wschat-mail-categories.util';
import {
  WSCHAT_MAIL_TRASH_CURSOR_TTL_MS,
  WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME,
} from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';
import { WschatMailTrashMirrorService } from 'src/modules/messaging/wschat-mail-trash-mirror/services/wschat-mail-trash-mirror.service';
import { WschatMailboxTrashScanService } from 'src/modules/messaging/wschat-mail-trash-mirror/services/wschat-mailbox-trash-scan.service';

const WORKSPACE_ID = 'workspace-1';
const CHANNEL_ID = 'channel-imap';
const ALL_MAIL = '[Gmail]/All Mail';
const TRASH = '[Gmail]/Trash';
const ONE = '<one@example.com>';
const TWO = '<two@example.com>';
const CURSOR_KEY = `wschat-mail-trash-cursor:${WORKSPACE_ID}:${CHANNEL_ID}`;

const IMAP_CHANNEL = {
  id: CHANNEL_ID,
  connectedAccountId: 'account-imap',
  connectedAccount: { provider: 'imap_smtp_caldav' },
};

const association = (
  overrides: Partial<FakeAssociation> & Pick<FakeAssociation, 'id'>,
): FakeAssociation => ({
  messageId: `message-of-${overrides.id}`,
  messageThreadId: 'thread-1',
  messageChannelId: CHANNEL_ID,
  messageExternalId: `${ALL_MAIL}:10`,
  headerMessageId: ONE,
  deletedAt: null,
  wschatMailTrashLabels: null,
  wschatMailTrashExternalId: null,
  direction: 'INCOMING',
  ...overrides,
});

type Folders = Parameters<typeof buildFakeImapServer>[0]['folders'];

const gmail = (folders: Folders, uidValidity?: Record<string, number>) =>
  buildFakeImapServer({
    folders: { INBOX: {}, [ALL_MAIL]: {}, [TRASH]: {}, ...folders },
    specialUse: { INBOX: '\\Inbox', [ALL_MAIL]: '\\All', [TRASH]: '\\Trash' },
    isGmail: true,
    uidValidity,
  });

const setUp = ({
  rows,
  mailbox = gmail({}),
  isFieldActive = true,
  channel = IMAP_CHANNEL as unknown,
  importedFolders = [{ messageChannelId: CHANNEL_ID, externalId: ALL_MAIL }],
  cache = new Map<string, unknown>(),
  failingIds = new Set<string>(),
}: {
  rows: FakeAssociation[];
  mailbox?: ReturnType<typeof buildFakeImapServer>;
  isFieldActive?: boolean;
  channel?: unknown;
  importedFolders?: { messageChannelId: string; externalId: string }[];
  cache?: Map<string, unknown>;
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
  const imapClientProvider = {
    getClient: jest.fn(async (_connectedAccountId: string) => mailbox.client),
    closeClient: jest.fn(async () => undefined),
  };
  const cacheStorage = {
    get: jest.fn(async (key: string) => cache.get(key)),
    set: jest.fn(async (key: string, value: unknown, _ttl?: number) => {
      cache.set(key, value);
    }),
  };
  const messageChannelRepository = {
    findOne: jest.fn(
      async ({ where }: { where: { id: string; workspaceId: string } }) =>
        where.id === CHANNEL_ID && where.workspaceId === WORKSPACE_ID
          ? channel
          : null,
    ),
    find: jest.fn(async () => [
      { id: CHANNEL_ID, messageFolderImportPolicy: 'ALL_FOLDERS' },
    ]),
  };
  const messageFolderRepository = {
    find: jest.fn(async () =>
      importedFolders.map((folder) => ({ ...folder, isSynced: true })),
    ),
  };
  const mailboxTrashService = new MyMailboxTrashService(
    imapClientProvider as never,
  );
  const searchSpy = jest.spyOn(mailbox.client, 'search');

  return {
    service: new WschatMailTrashMirrorService(
      workspaceCacheService as never,
      workspaceOrmManager as never,
      new WschatMailboxTrashScanService(
        mailboxTrashService,
        cacheStorage as never,
      ),
      messageChannelRepository as never,
      messageFolderRepository as never,
    ),
    restoreService: new MyMailThreadsRestoreService(
      workspaceOrmManager as never,
      workspaceCacheService as never,
      {
        findOwnMailChannels: jest.fn(async () => ({
          messageChannelIds: [CHANNEL_ID],
          ownHandles: new Set<string>(),
          channelByMessageChannelId: new Map([
            [CHANNEL_ID, { provider: 'imap_smtp_caldav' }],
          ]),
          connectedAccountIdByMessageChannelId: new Map([
            [CHANNEL_ID, 'account-imap'],
          ]),
        })),
      } as never,
      mailboxTrashService,
    ),
    writes,
    readConditions,
    imapClientProvider,
    messageChannelRepository,
    cacheStorage,
    cache,
    searchSpy,
  };
};

const mirror = (
  service: WschatMailTrashMirrorService,
  workspaceId = WORKSPACE_ID,
) => service.mirror({ workspaceId, messageChannelId: CHANNEL_ID });

const deletedIds = (rows: FakeAssociation[]) =>
  rows.filter(({ deletedAt }) => deletedAt !== null).map(({ id }) => id);

describe('WschatMailTrashMirrorService', () => {
  it('should move a message deleted in the mailbox to the CRM trash, with its place and labels by direction', async () => {
    const mailbox = gmail({
      [TRASH]: { 5: { messageId: ONE }, 6: { messageId: TWO } },
    });
    const rows = [
      association({ id: 'incoming' }),
      association({
        id: 'outgoing',
        headerMessageId: TWO,
        messageExternalId: `${ALL_MAIL}:11`,
        direction: 'OUTGOING',
      }),
    ];
    const { service, cache, cacheStorage } = setUp({ rows, mailbox });

    await mirror(service);

    expect(rows).toEqual([
      expect.objectContaining({
        id: 'incoming',
        deletedAt: expect.any(Date),
        wschatMailTrashLabels: ['\\Inbox'],
        wschatMailTrashExternalId: `${TRASH}:5`,
      }),
      expect.objectContaining({
        id: 'outgoing',
        deletedAt: expect.any(Date),
        wschatMailTrashLabels: [],
        wschatMailTrashExternalId: `${TRASH}:6`,
      }),
    ]);
    expect(cache.get(CURSOR_KEY)).toEqual({ uidValidity: '1', highestUid: 6 });
    expect(cacheStorage.set).toHaveBeenCalledWith(
      CURSOR_KEY,
      expect.anything(),
      WSCHAT_MAIL_TRASH_CURSOR_TTL_MS,
    );
    expect(mailbox.server.changes).toEqual([]);
  });

  it('should let «Восстановить» bring a message deleted in Gmail back to the inbox', async () => {
    const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
    const rows = [association({ id: 'incoming' })];
    const { service, restoreService } = setUp({ rows, mailbox });

    await mirror(service);
    await restoreService.restoreThreads({
      userWorkspaceId: 'me',
      workspaceId: WORKSPACE_ID,
      messageThreadIds: ['thread-1'],
    });

    expect(mailbox.folderContents(TRASH)).toEqual({});
    expect(Object.values(mailbox.folderContents(ALL_MAIL))).toEqual([ONE]);
    const [newUid] = Object.keys(mailbox.folderContents(ALL_MAIL));

    expect(mailbox.labelsOf(ALL_MAIL, Number(newUid))).toEqual(['\\Inbox']);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        deletedAt: null,
        messageExternalId: `${ALL_MAIL}:${newUid}`,
        wschatMailTrashLabels: null,
        wschatMailTrashExternalId: null,
      }),
    );
  });

  it('should leave a message whose original is still in its folder (a copy in the trash)', async () => {
    const mailbox = gmail({
      [ALL_MAIL]: { 10: { messageId: ONE } },
      [TRASH]: { 5: { messageId: ONE } },
    });
    const rows = [association({ id: 'kept' })];
    const { service, writes } = setUp({ rows, mailbox });

    await mirror(service);

    expect(deletedIds(rows)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('should count a message as deleted when its old uid holds another message', async () => {
    const mailbox = gmail({
      [ALL_MAIL]: { 10: { messageId: TWO } },
      [TRASH]: { 5: { messageId: ONE } },
    });
    const rows = [association({ id: 'replaced' })];
    const { service } = setUp({ rows, mailbox });

    await mirror(service);

    expect(deletedIds(rows)).toEqual(['replaced']);
  });

  it('should skip trash messages the CRM does not have, links already deleted in the CRM and messages without a real Message-ID', async () => {
    const mailbox = gmail({
      [TRASH]: {
        5: { messageId: '<stranger@example.com>' },
        6: { messageId: TWO },
        7: {},
        8: { messageId: '17' },
      },
    });
    const rows = [
      association({
        id: 'deleted-in-crm',
        headerMessageId: TWO,
        deletedAt: new Date('2026-11-30'),
      }),
      association({ id: 'uid-instead-of-id', headerMessageId: '17' }),
    ];
    const { service, writes } = setUp({ rows, mailbox });

    await mirror(service);

    expect(writes).toEqual([]);
    expect(rows[1].deletedAt).toBeNull();
  });

  it('should not match a Message-ID that only contains or extends the stored one', async () => {
    const mailbox = gmail({
      [TRASH]: {
        5: { messageId: '<one@example.com.au>' },
        6: { messageId: '<xone@example.com>' },
      },
    });
    const rows = [association({ id: 'similar' })];
    const { service, writes } = setUp({ rows, mailbox });

    await mirror(service);

    expect(writes).toEqual([]);
  });

  describe('cursor', () => {
    it('should not read messages when the trash has no new uids', async () => {
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
      const rows = [association({ id: 'incoming' })];
      const { service, searchSpy } = setUp({ rows, mailbox });

      await mirror(service);
      const fetchesAfterFirstRun = mailbox.server.fetches.length;

      searchSpy.mockClear();
      await mirror(service);

      expect(mailbox.server.fetches).toHaveLength(fetchesAfterFirstRun);
      expect(searchSpy).not.toHaveBeenCalled();
    });

    it('should read only the uids past the cursor', async () => {
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
      const rows = [
        association({ id: 'before' }),
        association({
          id: 'after',
          headerMessageId: TWO,
          messageExternalId: `${ALL_MAIL}:11`,
        }),
      ];
      const { service } = setUp({
        rows,
        mailbox,
        cache: new Map([[CURSOR_KEY, { uidValidity: '1', highestUid: 5 }]]),
      });

      mailbox.deliver(TRASH, TWO);
      await mirror(service);

      expect(deletedIds(rows)).toEqual(['after']);
    });

    it('should read the trash from the start when UIDVALIDITY changed', async () => {
      const mailbox = gmail(
        { [TRASH]: { 5: { messageId: ONE } } },
        {
          [TRASH]: 2,
        },
      );
      const rows = [association({ id: 'incoming' })];
      const { service, cache } = setUp({
        rows,
        mailbox,
        cache: new Map([[CURSOR_KEY, { uidValidity: '1', highestUid: 999 }]]),
      });

      await mirror(service);

      expect(deletedIds(rows)).toEqual(['incoming']);
      expect(cache.get(CURSOR_KEY)).toEqual({
        uidValidity: '2',
        highestUid: 5,
      });
    });

    it('should stop at the batch size and go on with the next run', async () => {
      const trash: Folders[string] = {};
      const rows: FakeAssociation[] = [];

      for (let index = 1; index <= 620; index++) {
        trash[index] = { messageId: `<m${index}@example.com>` };
        rows.push(
          association({
            id: `a${index}`,
            headerMessageId: `<m${index}@example.com>`,
            messageExternalId: `${ALL_MAIL}:${1000 + index}`,
          }),
        );
      }
      const mailbox = gmail({ [TRASH]: trash });
      const { service, cache } = setUp({ rows, mailbox });

      await mirror(service);

      expect(deletedIds(rows)).toHaveLength(500);
      expect(cache.get(CURSOR_KEY)).toEqual({
        uidValidity: '1',
        highestUid: 500,
      });

      await mirror(service);

      expect(deletedIds(rows)).toHaveLength(620);
      expect(cache.get(CURSOR_KEY)).toEqual({
        uidValidity: '1',
        highestUid: 620,
      });
    });

    it('should keep the cursor before what failed and delete nothing beyond what was handled', async () => {
      const trash: Folders[string] = {};
      const rows: FakeAssociation[] = [];

      for (let index = 1; index <= 250; index++) {
        trash[index] = { messageId: `<m${index}@example.com>` };
        rows.push(
          association({
            id: `a${index}`,
            headerMessageId: `<m${index}@example.com>`,
            messageExternalId: `${ALL_MAIL}:${1000 + index}`,
          }),
        );
      }
      const mailbox = gmail({ [TRASH]: trash });
      const { service, cache } = setUp({
        rows,
        mailbox,
        failingIds: new Set(['a150']),
      });

      await expect(mirror(service)).resolves.toBeUndefined();

      expect(deletedIds(rows)).toEqual(
        Array.from({ length: 100 }, (_, index) => `a${index + 1}`),
      );
      expect(cache.get(CURSOR_KEY)).toEqual({
        uidValidity: '1',
        highestUid: 100,
      });
    });

    it('should stop with nothing marked and the cursor in place when the connection dies, even silently', async () => {
      for (const breakMailbox of [
        (mailbox: ReturnType<typeof gmail>) =>
          mailbox.server.dropConnectionOnFetchIn.add(ALL_MAIL),
        // imapflow answers an empty fetch once the link closed: the trash chunk must not look empty
        (mailbox: ReturnType<typeof gmail>) =>
          mailbox.server.closeSilentlyOnFetchIn.add(TRASH),
        (mailbox: ReturnType<typeof gmail>) =>
          mailbox.server.closeSilentlyOnFetchIn.add(ALL_MAIL),
        (mailbox: ReturnType<typeof gmail>) =>
          mailbox.server.failSearchIn.add(TRASH),
      ]) {
        const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
        const rows = [association({ id: 'incoming' })];
        const { service, cache, writes, imapClientProvider } = setUp({
          rows,
          mailbox,
        });

        breakMailbox(mailbox);
        await expect(mirror(service)).resolves.toBeUndefined();

        expect(writes).toEqual([]);
        expect(cache.has(CURSOR_KEY)).toBe(false);
        expect(imapClientProvider.closeClient).toHaveBeenCalledTimes(1);
      }
    });

    it('should leave unmarked what a folder could not answer for, and go on with the next chunks', async () => {
      for (const breakFolder of [
        (mailbox: ReturnType<typeof gmail>) =>
          mailbox.server.refuseSelectOf.add(ALL_MAIL),
        (mailbox: ReturnType<typeof gmail>) =>
          mailbox.server.failSearchIn.add(ALL_MAIL),
      ]) {
        const trash: Folders[string] = {};
        const rows: FakeAssociation[] = [];

        for (let index = 1; index <= 150; index++) {
          trash[index] = { messageId: `<m${index}@example.com>` };
          rows.push(
            association({
              id: `a${index}`,
              headerMessageId: `<m${index}@example.com>`,
              messageExternalId: `${ALL_MAIL}:${1000 + index}`,
            }),
          );
        }
        const mailbox = gmail({ [TRASH]: trash });
        const { service, cache, writes } = setUp({ rows, mailbox });

        breakFolder(mailbox);
        await mirror(service);

        expect(writes).toEqual([]);
        // Both chunks' envelopes were read from the trash
        expect(mailbox.server.fetches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: TRASH,
              range: expect.stringMatching(/^1,2,/),
            }),
            expect.objectContaining({
              path: TRASH,
              range: expect.stringMatching(/^101,102,/),
            }),
          ]),
        );
        expect(cache.get(CURSOR_KEY)).toEqual({
          uidValidity: '1',
          highestUid: 150,
        });
      }
    });
  });

  describe('a message still somewhere in the mailbox', () => {
    const plainMailbox = (folders: Folders, noselect: string[] = []) =>
      buildFakeImapServer({
        folders: {
          INBOX: {},
          Sent: {},
          Archive: {},
          Spam: {},
          Trash: {},
          ...folders,
        },
        specialUse: { INBOX: '\\Inbox', Sent: '\\Sent', Trash: '\\Trash' },
        noselect,
      });
    // The import reads only these, as the database says
    const readFolders = ['INBOX', 'Sent'].map((externalId) => ({
      messageChannelId: CHANNEL_ID,
      externalId,
    }));

    it('should keep a message sent to oneself when only its Sent copy was deleted', async () => {
      const mailbox = plainMailbox({
        INBOX: { 10: { messageId: ONE } },
        Trash: { 5: { messageId: ONE } },
      });
      const rows = [
        association({ id: 'to-self', messageExternalId: 'Sent:20' }),
      ];
      const { service, writes } = setUp({
        rows,
        mailbox,
        importedFolders: readFolders,
      });

      await mirror(service);

      expect(writes).toEqual([]);
    });

    it('should keep a message moved to a folder the import does not read, a copy sitting in the trash', async () => {
      for (const folder of ['Archive', 'Clients 2026']) {
        const mailbox = plainMailbox({
          [folder]: { 30: { messageId: ONE } },
          Trash: { 5: { messageId: ONE } },
        });
        const rows = [
          association({ id: 'moved', messageExternalId: 'INBOX:10' }),
        ];
        const { service, writes } = setUp({
          rows,
          mailbox,
          importedFolders: readFolders,
        });

        await mirror(service);

        expect(writes).toEqual([]);
      }
    });

    it('should keep a message whose stored uid is stale but which lives in the same folder under another uid', async () => {
      const mailbox = gmail({
        [ALL_MAIL]: { 44: { messageId: ONE } },
        [TRASH]: { 5: { messageId: ONE } },
      });
      const rows = [association({ id: 'stale-uid' })];
      const { service, writes } = setUp({ rows, mailbox });

      await mirror(service);

      expect(writes).toEqual([]);
    });

    it('should mark a message left only in spam and the trash, never opening a \\Noselect folder', async () => {
      const mailbox = plainMailbox(
        {
          INBOX: { 10: { messageId: TWO } },
          Spam: { 7: { messageId: ONE } },
          Trash: { 5: { messageId: ONE } },
          '[Folders]': {},
        },
        ['[Folders]'],
      );
      const rows = [
        association({ id: 'gone', messageExternalId: 'Old folder:3' }),
      ];
      const { service } = setUp({
        rows,
        mailbox,
        importedFolders: readFolders,
      });

      await mirror(service);

      expect(rows[0]).toEqual(
        expect.objectContaining({
          deletedAt: expect.any(Date),
          wschatMailTrashExternalId: 'Trash:5',
        }),
      );
      expect(new Set(mailbox.server.searches.map(({ path }) => path))).toEqual(
        new Set(['Trash', 'INBOX', 'Sent', 'Archive']),
      );
    });

    it('should ask only "All Mail" when the mailbox has one', async () => {
      const mailbox = gmail({
        INBOX: { 3: { messageId: TWO } },
        [TRASH]: { 5: { messageId: ONE } },
      });
      const rows = [association({ id: 'gone' })];
      const { service } = setUp({ rows, mailbox });

      await mirror(service);

      expect(deletedIds(rows)).toEqual(['gone']);
      expect(mailbox.server.searches.map(({ path }) => path)).toEqual([
        TRASH,
        TRASH,
        ALL_MAIL,
      ]);
    });

    it('should mark nothing on a server whose header search finds nothing, and move the cursor on', async () => {
      const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
      const rows = [association({ id: 'incoming' })];
      const { service, writes, cache } = setUp({ rows, mailbox });

      mailbox.server.headerSearchBroken = true;
      await mirror(service);

      expect(writes).toEqual([]);
      expect(cache.get(CURSOR_KEY)).toEqual({
        uidValidity: '1',
        highestUid: 5,
      });
    });

    it('should go on to the folders when the quick check FETCH is refused on a living connection', async () => {
      const mailbox = plainMailbox({
        Archive: { 3: { messageId: TWO } },
        Trash: { 5: { messageId: ONE }, 6: { messageId: TWO } },
      });
      const rows = [
        association({ id: 'gone', messageExternalId: 'Archive:9' }),
        association({
          id: 'kept',
          headerMessageId: TWO,
          messageExternalId: 'Archive:3',
        }),
      ];
      const { service, cache } = setUp({ rows, mailbox });

      mailbox.server.refuseFetchIn.add('Archive');
      await mirror(service);

      expect(deletedIds(rows)).toEqual(['gone']);
      expect(cache.get(CURSOR_KEY)).toEqual({
        uidValidity: '1',
        highestUid: 6,
      });
    });
  });

  it('should keep labels an interrupted deletion already saved, writing only the place', async () => {
    const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
    const rows = [
      association({
        id: 'interrupted',
        wschatMailTrashLabels: ['\\Important', '\\Starred'],
      }),
    ];
    const { service } = setUp({ rows, mailbox });

    await mirror(service);

    expect(rows[0]).toEqual(
      expect.objectContaining({
        deletedAt: expect.any(Date),
        wschatMailTrashLabels: ['\\Important', '\\Starred'],
        wschatMailTrashExternalId: `${TRASH}:5`,
      }),
    );
  });

  it('should touch neither another mailbox nor another workspace', async () => {
    const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
    const rows = [
      association({ id: 'other-mailbox', messageChannelId: 'channel-other' }),
    ];
    const { service, writes, imapClientProvider } = setUp({ rows, mailbox });

    await mirror(service);

    expect(writes).toEqual([]);
    expect(imapClientProvider.getClient).toHaveBeenCalledWith('account-imap');

    const ownRows = [association({ id: 'own' })];
    const otherWorkspace = setUp({ rows: ownRows, mailbox });

    await mirror(otherWorkspace.service, 'workspace-2');

    expect(otherWorkspace.writes).toEqual([]);
    expect(otherWorkspace.imapClientProvider.getClient).not.toHaveBeenCalled();
  });

  it('should leave at once without the fields, reading no column', async () => {
    const rows = [association({ id: 'incoming' })];
    const {
      service,
      readConditions,
      imapClientProvider,
      messageChannelRepository,
    } = setUp({ rows, isFieldActive: false });

    await mirror(service);

    expect(readConditions).toEqual([]);
    expect(messageChannelRepository.findOne).not.toHaveBeenCalled();
    expect(imapClientProvider.getClient).not.toHaveBeenCalled();
  });

  it('should leave mailboxes that are not IMAP and a trash the import reads', async () => {
    const rows = [association({ id: 'incoming' })];
    const google = setUp({
      rows,
      channel: { ...IMAP_CHANNEL, connectedAccount: { provider: 'google' } },
    });

    await mirror(google.service);
    expect(google.imapClientProvider.getClient).not.toHaveBeenCalled();

    const mailbox = gmail({ [TRASH]: { 5: { messageId: ONE } } });
    const imported = setUp({
      rows,
      mailbox,
      importedFolders: [{ messageChannelId: CHANNEL_ID, externalId: TRASH }],
    });

    await mirror(imported.service);
    expect(mailbox.client.status).not.toHaveBeenCalled();
    expect(imported.writes).toEqual([]);
  });

  it('should destroy a deleted twin of a living link and keep a lone deleted link, even when the mailbox is unreachable', async () => {
    const rows = [
      association({
        id: 'twin',
        messageId: 'message-1',
        deletedAt: new Date('2026-11-30'),
      }),
      association({ id: 'living', messageId: 'message-1' }),
      association({
        id: 'lone',
        messageId: 'message-2',
        deletedAt: new Date('2026-11-30'),
      }),
      association({
        id: 'other-mailbox-twin',
        messageId: 'message-1',
        messageChannelId: 'channel-other',
        deletedAt: new Date('2026-11-30'),
      }),
    ];
    const { service, writes, imapClientProvider } = setUp({ rows });

    imapClientProvider.getClient.mockRejectedValue(new Error('ECONNREFUSED'));
    await mirror(service);

    expect(writes).toEqual([
      expect.objectContaining({ kind: 'delete', ids: ['twin'] }),
    ]);
    expect(rows.map(({ id }) => id)).toEqual([
      'living',
      'lone',
      'other-mailbox-twin',
    ]);
  });

  it('should queue the mirror apart from the categories, so one failing to queue never stops the other', async () => {
    const add = jest.fn(async (name: string) => {
      if (name !== WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME) {
        throw new Error('Queue refused');
      }
    });

    await enqueueWschatMailCategories(
      { add } as never,
      [CHANNEL_ID],
      WORKSPACE_ID,
    );

    expect(add).toHaveBeenCalledWith(
      WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME,
      { workspaceId: WORKSPACE_ID, messageChannelId: CHANNEL_ID },
      expect.objectContaining({
        deduplication: {
          id: `wschat-mail-trash-mirror:${WORKSPACE_ID}:${CHANNEL_ID}`,
        },
      }),
    );

    const refusingMirror = jest.fn(async (name: string) => {
      if (name === WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME) {
        throw new Error('Queue refused');
      }
    });

    await enqueueWschatMailCategories(
      { add: refusingMirror } as never,
      [CHANNEL_ID],
      WORKSPACE_ID,
    );

    expect(refusingMirror).toHaveBeenCalledWith(
      'WschatMailCategoriesJob',
      expect.anything(),
      expect.anything(),
    );
  });
});
