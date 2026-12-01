import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { WschatMailCategoriesService } from 'src/modules/messaging/wschat-mail-categories/services/wschat-mail-categories.service';

const WORKSPACE_ID = 'workspace-1';
const CHANNEL_ID = 'channel-1';
// What the records API refuses in one update (QUERY_MAX_RECORDS)
const UPDATE_LIMIT = 200;

const GMAIL_CHANNEL = {
  id: CHANNEL_ID,
  connectedAccountId: 'account-1',
  connectedAccount: {
    provider: 'imap_smtp_caldav',
    connectionParameters: { IMAP: { host: 'imap.gmail.com' } },
  },
};

const ALL_MAIL = '[Gmail]/All Mail';

const ROWS = [
  { id: 'a1', messageExternalId: `${ALL_MAIL}:10` },
  { id: 'a2', messageExternalId: `${ALL_MAIL}:20` },
  { id: 'a3', messageExternalId: `${ALL_MAIL}:30` },
  { id: 'a4', messageExternalId: null },
];

const TWO_FOLDER_ROWS = [
  { id: 'inbox-1', messageExternalId: 'INBOX:5' },
  { id: 'all-1', messageExternalId: `${ALL_MAIL}:10` },
];

const FOUND: Record<string, number[]> = {
  'category:primary': [10, 30],
  'category:promotions': [20],
  'category:social': [],
  'category:updates': [10],
  'category:forums': [],
};

type SearchQuery = { gmraw: string; uid: string };

const mailboxGone = () =>
  Object.assign(new Error('Command failed'), {
    responseStatus: 'NO',
    serverResponseCode: 'NONEXISTENT',
  });

const serverBusy = () =>
  Object.assign(new Error('Command failed'), {
    responseStatus: 'NO',
    responseText: 'Server busy, try again later',
  });

const connectionLost = () =>
  Object.assign(new Error('Connection not available'), {
    code: 'NoConnection',
  });

const buildService = ({
  channel = GMAIL_CHANNEL as unknown,
  isFieldActive = true,
  rows = ROWS as { id: string; messageExternalId: string | null }[],
  capabilities = ['IMAP4rev1', 'X-GM-EXT-1'],
  search = jest.fn(
    async ({ gmraw }: SearchQuery): Promise<number[] | false> => FOUND[gmraw],
  ) as jest.Mock,
  getMailboxLock = jest.fn(
    async (_path: string): Promise<{ release: () => void }> => ({
      release: jest.fn(),
    }),
  ) as jest.Mock,
} = {}) => {
  const queryCalls: { method: string; args: unknown[] }[] = [];
  // Refuses more rows than the real records API does
  const update = jest.fn(
    async (
      criteria: { id: { value: string[] }; messageChannelId: string },
      _values: { wschatMailCategories: string[] },
    ) => {
      if (criteria.id.value.length > UPDATE_LIMIT) {
        throw new Error('Cannot update more than 200 records at once');
      }

      return {};
    },
  );
  const client = {
    capabilities: new Map(capabilities.map((name) => [name, true])),
    search,
    getMailboxLock,
    enabled: new Set<string>(),
    usable: true,
  };
  const imapClientProvider = {
    getClient: jest.fn(async () => client),
    closeClient: jest.fn(async () => undefined),
  };
  const builder: Record<string, unknown> = {};

  for (const method of [
    'select',
    'addSelect',
    'andWhere',
    'orderBy',
    'limit',
  ]) {
    builder[method] = (...args: unknown[]) => {
      queryCalls.push({ method, args });

      return builder;
    };
  }
  builder.getRawMany = async () => rows;

  const workspaceOrmManager = {
    executeInWorkspaceContext: jest.fn(async (callback: () => unknown) =>
      callback(),
    ),
    getRepositoryWithoutPermissionChecks: jest.fn(
      (_name: string, _options?: { shouldSkipEventEmission?: boolean }) => ({
        createQueryBuilder: () => builder,
        update,
      }),
    ),
  };
  const workspaceCacheService = {
    getOrRecompute: jest.fn(async () => ({
      flatFieldMetadataMaps: {
        byUniversalIdentifier: isFieldActive
          ? {
              [WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER]: {
                isActive: true,
              },
            }
          : {},
      },
    })),
  };
  const messageChannelRepository = {
    findOne: jest.fn(async () => channel),
  };

  const service = new WschatMailCategoriesService(
    workspaceCacheService as never,
    workspaceOrmManager as never,
    imapClientProvider as never,
    messageChannelRepository as never,
  );

  return {
    service,
    client,
    update,
    search,
    imapClientProvider,
    messageChannelRepository,
    workspaceOrmManager,
    queryCalls,
  };
};

const run = (service: WschatMailCategoriesService) =>
  service.assignCategories({
    workspaceId: WORKSPACE_ID,
    messageChannelId: CHANNEL_ID,
  });

const writtenCategories = (
  update: ReturnType<typeof buildService>['update'],
): Record<string, string[]> =>
  Object.fromEntries(
    update.mock.calls.flatMap(([criteria, values]) =>
      criteria.id.value.map((id) => [id, values.wschatMailCategories]),
    ),
  );

describe('WschatMailCategoriesService', () => {
  it('should search the five categories within the batch uids and write every category found', async () => {
    const { service, update, search, imapClientProvider } = buildService();

    await run(service);

    expect(search).toHaveBeenCalledTimes(5);
    expect(search).toHaveBeenCalledWith(
      { gmraw: 'category:primary', uid: '10:30' },
      { uid: true },
    );
    expect(writtenCategories(update)).toEqual({
      a1: [MyMailCategory.PRIMARY, MyMailCategory.UPDATES],
      a2: [MyMailCategory.PROMOTIONS],
      a3: [MyMailCategory.PRIMARY],
      a4: [],
    });
    for (const [criteria] of update.mock.calls) {
      expect(criteria.messageChannelId).toBe(CHANNEL_ID);
    }
    expect(imapClientProvider.closeClient).toHaveBeenCalledTimes(1);
  });

  it('should write without record events', async () => {
    const { service, workspaceOrmManager } = buildService();

    await run(service);

    expect(
      workspaceOrmManager.getRepositoryWithoutPermissionChecks,
    ).toHaveBeenCalledWith('messageChannelMessageAssociation', {
      shouldSkipEventEmission: true,
    });
  });

  it('should write a group larger than the records API allows in one update', async () => {
    const rows = Array.from({ length: 450 }, (_, index) => ({
      id: `big-${index}`,
      messageExternalId: `${ALL_MAIL}:${index + 1}`,
    }));
    const { service, update } = buildService({
      rows,
      search: jest.fn(async () => []) as jest.Mock,
    });

    await run(service);

    const written = writtenCategories(update);

    expect(Object.keys(written)).toHaveLength(450);
    expect(Object.values(written).every((value) => value.length === 0)).toBe(
      true,
    );
  });

  it('should read only unchecked messages of this mailbox, newest first, one batch', async () => {
    const { service, queryCalls } = buildService();

    await run(service);

    expect(queryCalls).toEqual(
      expect.arrayContaining([
        {
          method: 'andWhere',
          args: [
            'association.messageChannelId = :messageChannelId',
            { messageChannelId: CHANNEL_ID },
          ],
        },
        {
          method: 'andWhere',
          args: ['"association"."wschatMailCategories" IS NULL'],
        },
        { method: 'orderBy', args: ['association.createdAt', 'DESC'] },
        { method: 'limit', args: [500] },
      ]),
    );
  });

  it('should do nothing, not even read the table, while the field does not exist', async () => {
    const { service, workspaceOrmManager, messageChannelRepository } =
      buildService({ isFieldActive: false });

    await run(service);

    expect(messageChannelRepository.findOne).not.toHaveBeenCalled();
    expect(
      workspaceOrmManager.getRepositoryWithoutPermissionChecks,
    ).not.toHaveBeenCalled();
  });

  it('should never connect to a mail server that is not Gmail', async () => {
    const { service, imapClientProvider, update } = buildService({
      channel: {
        ...GMAIL_CHANNEL,
        connectedAccount: {
          provider: 'imap_smtp_caldav',
          connectionParameters: { IMAP: { host: 'imap.mail.ru' } },
        },
      },
    });

    await run(service);

    expect(imapClientProvider.getClient).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('should not connect when nothing is left to check', async () => {
    const { service, imapClientProvider } = buildService({ rows: [] });

    await run(service);

    expect(imapClientProvider.getClient).not.toHaveBeenCalled();
  });

  it('should leave without writing anything when the server lacks the Gmail extension', async () => {
    const { service, update, search, imapClientProvider } = buildService({
      capabilities: ['IMAP4rev1'],
    });

    await expect(run(service)).resolves.toBeUndefined();
    expect(search).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(imapClientProvider.closeClient).toHaveBeenCalledTimes(1);
  });

  it('should check the messages of a folder gone from the server as in no tab', async () => {
    const { service, update } = buildService({
      rows: TWO_FOLDER_ROWS,
      getMailboxLock: jest.fn(async (path: string) =>
        path === 'INBOX'
          ? Promise.reject(mailboxGone())
          : { release: jest.fn() },
      ) as jest.Mock,
    });

    await run(service);

    const written = writtenCategories(update);

    expect(written['inbox-1']).toEqual([]);
    expect(written['all-1']).toEqual([
      MyMailCategory.PRIMARY,
      MyMailCategory.UPDATES,
    ]);
  });

  it('should leave a folder unchecked when the server refuses it for now, and go on', async () => {
    const { service, update } = buildService({
      rows: TWO_FOLDER_ROWS,
      getMailboxLock: jest.fn(async (path: string) =>
        path === 'INBOX'
          ? Promise.reject(serverBusy())
          : { release: jest.fn() },
      ) as jest.Mock,
    });

    await run(service);

    const written = writtenCategories(update);

    expect(written).not.toHaveProperty('inbox-1');
    expect(written['all-1']).toEqual([
      MyMailCategory.PRIMARY,
      MyMailCategory.UPDATES,
    ]);
  });

  it('should leave a folder unchecked when a search fails on a live connection, and go on', async () => {
    const { service, update } = buildService({
      rows: TWO_FOLDER_ROWS,
      search: jest.fn(async ({ gmraw, uid }: SearchQuery) =>
        uid === '5:5' ? false : FOUND[gmraw],
      ) as jest.Mock,
    });

    await run(service);

    const written = writtenCategories(update);

    expect(written).not.toHaveProperty('inbox-1');
    expect(written['all-1']).toEqual([
      MyMailCategory.PRIMARY,
      MyMailCategory.UPDATES,
    ]);
  });

  it('should stop when a search fails because the connection is gone, keeping what was written', async () => {
    const search = jest.fn() as jest.Mock;
    const { service, update, client, imapClientProvider } = buildService({
      rows: TWO_FOLDER_ROWS,
      search,
    });

    search.mockImplementation(async ({ uid }: SearchQuery) => {
      if (uid === '10:10') {
        client.usable = false;

        return false;
      }

      return [5];
    });

    await expect(run(service)).resolves.toBeUndefined();

    const written = writtenCategories(update);

    expect(written['inbox-1']).toEqual(Object.values(MyMailCategory));
    expect(written).not.toHaveProperty('all-1');
    expect(imapClientProvider.closeClient).toHaveBeenCalledTimes(1);
  });

  it('should stop when selecting a folder fails on a lost connection, keeping what was written', async () => {
    const getMailboxLock = jest.fn() as jest.Mock;
    const { service, update, client } = buildService({
      rows: TWO_FOLDER_ROWS,
      getMailboxLock,
      search: jest.fn(async () => [5]) as jest.Mock,
    });

    getMailboxLock.mockImplementation(async (path: string) => {
      if (path === ALL_MAIL) {
        client.usable = false;

        throw connectionLost();
      }

      return { release: jest.fn() };
    });

    await expect(run(service)).resolves.toBeUndefined();

    const written = writtenCategories(update);

    expect(written['inbox-1']).toEqual(Object.values(MyMailCategory));
    expect(written).not.toHaveProperty('all-1');
  });
});
