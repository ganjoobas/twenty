import { MessageFolderImportPolicy } from 'twenty-shared/types';

import { MessageImportDriverExceptionCode } from 'src/modules/messaging/message-import-manager/drivers/exceptions/message-import-driver.exception';
import { ImapGetMessageListService } from 'src/modules/messaging/message-import-manager/drivers/imap/services/imap-get-message-list.service';

const FOLDERS = [
  {
    id: 'inbox',
    name: 'INBOX',
    externalId: 'INBOX:1',
    isSynced: true,
    syncCursor: null,
  },
  {
    id: 'all',
    name: 'All Mail',
    externalId: '[Gmail]/All Mail:9',
    isSynced: true,
    syncCursor: null,
  },
  {
    id: 'sent',
    name: 'Sent',
    externalId: '[Gmail]/Sent Mail:3',
    isSynced: true,
    syncCursor: null,
  },
];

const buildService = (
  capabilities: string[],
  missingFolderIds: string[] = [],
) => {
  const client = {
    capabilities: new Map(capabilities.map((name) => [name, true])),
    enabled: new Set<string>(),
    list: jest.fn(async () => [
      { path: 'INBOX', specialUse: '\\Inbox' },
      { path: '[Gmail]/All Mail', specialUse: '\\All' },
      { path: '[Gmail]/Sent Mail', specialUse: '\\Sent' },
    ]),
  };
  const imapClientProvider = {
    getClient: jest.fn(async () => client),
    closeClient: jest.fn(async () => undefined),
  };
  const service = new ImapGetMessageListService(
    imapClientProvider as never,
    {} as never,
    { handleError: jest.fn() } as never,
  );
  // The per-folder fetch is covered by imap-sync tests; here only which folders get fetched matters
  const getMessageList = jest
    .spyOn(
      service as never as {
        getMessageList: (client: unknown, folder: { id: string }) => unknown;
      },
      'getMessageList',
    )
    .mockImplementation(async (_client, folder) => {
      if (missingFolderIds.includes(folder.id)) {
        throw Object.assign(new Error('Mailbox does not exist'), {
          responseStatus: 'NO',
          serverResponseCode: 'NONEXISTENT',
        });
      }

      return {
        messageExternalIds: [],
        messageExternalIdsToDelete: [],
        nextSyncCursor: '',
        previousSyncCursor: null,
      };
    });

  return { service, getMessageList, client };
};

const fetchFolderIds = async (
  capabilities: string[],
  messageFolders: typeof FOLDERS = FOLDERS,
) => {
  const { service, client } = buildService(capabilities);

  const lists = await service.getMessageLists({
    connectedAccount: { id: 'account-1' },
    messageChannel: {
      messageFolderImportPolicy: MessageFolderImportPolicy.ALL_FOLDERS,
    },
    messageFolders,
  } as never);

  return { folderIds: lists.map(({ folderId }) => folderId), client };
};

describe('ImapGetMessageListService folders to fetch', () => {
  it('should fetch only All Mail from Gmail', async () => {
    const { folderIds } = await fetchFolderIds(['X-GM-EXT-1']);

    expect(folderIds).toEqual(['all']);
  });

  it('should fetch every folder of any other server, as before', async () => {
    const { folderIds, client } = await fetchFolderIds(['IMAP4rev1']);

    expect(folderIds).toEqual(['inbox', 'all', 'sent']);
    expect(client.list).not.toHaveBeenCalled();
  });

  it('should fetch every folder of Gmail while All Mail has no cursor and another folder has one', async () => {
    const { folderIds } = await fetchFolderIds(
      ['X-GM-EXT-1'],
      FOLDERS.map((folder) =>
        folder.id === 'inbox'
          ? { ...folder, syncCursor: '{"highestUid":5,"uidValidity":1}' }
          : folder,
      ) as never,
    );

    expect(folderIds).toEqual(['inbox', 'all', 'sent']);
  });

  describe('folders gone from the server', () => {
    const fetchLists = (missingFolderIds: string[], folders: typeof FOLDERS) =>
      buildService(['IMAP4rev1'], missingFolderIds).service.getMessageLists({
        connectedAccount: { id: 'account-1' },
        messageChannel: {
          messageFolderImportPolicy: MessageFolderImportPolicy.ALL_FOLDERS,
        },
        messageFolders: folders,
      } as never);

    it('should fail as temporary, not answer an empty mailbox, when the only folder is gone', async () => {
      await expect(
        fetchLists(
          ['all'],
          FOLDERS.filter(({ id }) => id === 'all'),
        ),
      ).rejects.toMatchObject({
        code: MessageImportDriverExceptionCode.TEMPORARY_ERROR,
      });
    });

    it('should skip a gone folder and return the others, as before', async () => {
      const lists = await fetchLists(
        ['inbox'],
        FOLDERS.filter(({ id }) => id !== 'sent'),
      );

      expect(lists.map(({ folderId }) => folderId)).toEqual(['all']);
    });

    it('should still answer nothing when no folder was to be read', async () => {
      await expect(fetchLists([], [])).resolves.toEqual([]);
    });
  });
});
