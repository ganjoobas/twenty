import { keepGmailAllMailFolder } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/keep-gmail-all-mail-folder.util';

const CURSOR = '{"highestUid":10,"uidValidity":1}';

type Folder = { id: string; externalId: string; syncCursor: string | null };

const buildFolders = (cursors: Record<string, string | null>): Folder[] => [
  { id: 'inbox', externalId: 'INBOX:1', syncCursor: cursors.inbox ?? null },
  {
    id: 'all',
    externalId: '[Gmail]/All Mail:9',
    syncCursor: cursors.all ?? null,
  },
  {
    id: 'important',
    externalId: '[Gmail]/Important:4',
    syncCursor: cursors.important ?? null,
  },
];

const GMAIL_MAILBOXES = [
  { path: 'INBOX', specialUse: '\\Inbox' },
  { path: '[Gmail]/All Mail', specialUse: '\\All' },
  { path: '[Gmail]/Important', specialUse: '\\Important' },
];

const buildClient = (
  capabilities: string[],
  list = jest.fn(async () => GMAIL_MAILBOXES),
) => ({
  capabilities: new Map(capabilities.map((name) => [name, true])),
  enabled: new Set<string>(),
  list,
});

const run = async (
  client: ReturnType<typeof buildClient>,
  mailboxFolders: Folder[],
  folders: Folder[] = mailboxFolders,
) => {
  const logger = { warn: jest.fn() };
  const result = await keepGmailAllMailFolder({
    client: client as never,
    folders,
    mailboxFolders,
    logger,
    connectedAccountId: 'account-1',
  });

  return { result, logger };
};

const GMAIL = ['IMAP4rev1', 'X-GM-EXT-1'];

describe('keepGmailAllMailFolder', () => {
  it('should read only All Mail on Gmail once All Mail has a cursor', async () => {
    const { result, logger } = await run(
      buildClient(GMAIL),
      buildFolders({ inbox: CURSOR, all: CURSOR, important: CURSOR }),
    );

    expect(result.map(({ id }) => id)).toEqual(['all']);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('should read only All Mail on a Gmail mailbox no folder of which is synced yet', async () => {
    const { result, logger } = await run(buildClient(GMAIL), buildFolders({}));

    expect(result.map(({ id }) => id)).toEqual(['all']);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['a new mailbox without cursors', {}],
    ['a mailbox after a cursor reset', {}],
    ['a mailbox with cursors', { inbox: CURSOR, all: CURSOR }],
    [
      'a mailbox where only the selected folder has a cursor',
      { inbox: CURSOR },
    ],
  ])(
    'should keep the selected folders when the policy left All Mail out, on %s',
    async (_case, cursors: Record<string, string | null>) => {
      const mailboxFolders = buildFolders(cursors);
      const folders = mailboxFolders.filter(({ id }) => id === 'inbox');

      const { result, logger } = await run(
        buildClient(GMAIL),
        mailboxFolders,
        folders,
      );

      expect(result).toBe(folders);
      expect(logger.warn).not.toHaveBeenCalled();
    },
  );

  it('should judge cursors on every folder of the mailbox, not only the selected ones', async () => {
    const mailboxFolders = buildFolders({ important: CURSOR });
    const folders = mailboxFolders.filter(({ id }) => id !== 'important');

    const { result, logger } = await run(
      buildClient(GMAIL),
      mailboxFolders,
      folders,
    );

    expect(result).toBe(folders);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('should keep the folders as they came, with one warning, while All Mail lacks a cursor that others have', async () => {
    const mailboxFolders = buildFolders({ inbox: CURSOR, important: CURSOR });

    const { result, logger } = await run(buildClient(GMAIL), mailboxFolders);

    // A fetch of All Mail alone would be a full sync and delete what INBOX imported
    expect(result).toBe(mailboxFolders);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('should leave any other server exactly as it was, without asking it anything', async () => {
    const client = buildClient(['IMAP4rev1', 'CONDSTORE']);
    const mailboxFolders = buildFolders({ inbox: CURSOR });
    const folders = mailboxFolders.slice(0, 1);

    const { result, logger } = await run(client, mailboxFolders, folders);

    expect(result).toBe(folders);
    expect(client.list).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('should keep the folders and warn once when All Mail is hidden in Gmail', async () => {
    const client = buildClient(
      GMAIL,
      jest.fn(async () =>
        GMAIL_MAILBOXES.filter(({ specialUse }) => specialUse !== '\\All'),
      ),
    );
    const mailboxFolders = buildFolders({});

    const { result, logger } = await run(client, mailboxFolders);

    expect(result).toBe(mailboxFolders);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('should keep the folders when the folder list fails', async () => {
    const client = buildClient(
      GMAIL,
      jest.fn(async () => {
        throw new Error('connection lost');
      }),
    );
    const mailboxFolders = buildFolders({});

    const { result, logger } = await run(client, mailboxFolders);

    expect(result).toBe(mailboxFolders);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
