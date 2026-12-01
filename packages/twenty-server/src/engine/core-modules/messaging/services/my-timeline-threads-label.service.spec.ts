import { FindOperator } from 'typeorm';

import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { MyTimelineThreadsLabelService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-label.service';
import { WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';

const GMAIL_ACCOUNT = {
  provider: 'imap_smtp_caldav',
  connectionParameters: { IMAP: { host: 'imap.gmail.com' } },
};
const OTHER_ACCOUNT = {
  provider: 'imap_smtp_caldav',
  connectionParameters: { IMAP: { host: 'imap.yandex.ru' } },
};

const MESSAGE_CHANNELS = [
  {
    id: 'channel-gmail',
    workspaceId: WORKSPACE_ID,
    connectedAccount: GMAIL_ACCOUNT,
  },
  {
    id: 'channel-other',
    workspaceId: WORKSPACE_ID,
    connectedAccount: OTHER_ACCOUNT,
  },
  {
    id: 'channel-colleague',
    workspaceId: WORKSPACE_ID,
    connectedAccount: OTHER_ACCOUNT,
  },
];

const MESSAGE_FOLDERS = [
  {
    id: 'folder-gmail-inbox',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-gmail',
    name: 'INBOX',
  },
  {
    id: 'folder-other-inbox',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-other',
    name: 'INBOX',
  },
  {
    id: 'folder-other-news',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-other',
    name: 'News',
  },
  {
    id: 'folder-other-empty',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-other',
    name: 'Empty',
  },
  {
    id: 'folder-colleague',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-colleague',
    name: 'Secret',
  },
];

const matches = (
  row: Record<string, unknown>,
  where: Record<string, unknown>,
) =>
  Object.entries(where).every(([key, expected]) =>
    expected instanceof FindOperator
      ? (expected.value as unknown[]).includes(row[key])
      : row[key] === expected,
  );

const fakeCoreRepository = (rows: Record<string, unknown>[]) => ({
  find: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
    rows.filter((row) => matches(row, where)),
  ),
});

// Like WorkspaceScopedRepository: the workspace id is merged into every query
const fakeWorkspaceScopedRepository = (rows: Record<string, unknown>[]) => ({
  find: jest.fn(
    async (
      workspaceId: string,
      { where }: { where: Record<string, unknown> },
    ) => rows.filter((row) => matches(row, { ...where, workspaceId })),
  ),
});

type Call = { method: string; args: unknown[] };

const buildService = ({
  presentCategories = [] as MyMailCategory[],
  folderIdsWithIncomingMail = [] as string[],
  isCategoriesFieldActive = true,
} = {}) => {
  const calls: Call[][] = [];

  const workspaceOrmManager = {
    executeInWorkspaceContext: jest.fn(async (callback: () => unknown) =>
      callback(),
    ),
    getRepositoryWithoutPermissionChecks: jest.fn(() => ({
      createQueryBuilder: () => {
        const builderCalls: Call[] = [];
        const builder: Record<string, unknown> = {};

        calls.push(builderCalls);
        for (const method of [
          'select',
          'addSelect',
          'setParameters',
          'innerJoin',
          'andWhere',
          'groupBy',
        ]) {
          builder[method] = (...args: unknown[]) => {
            builderCalls.push({ method, args });

            return builder;
          };
        }
        // The one category query: a bool_or per category alias, null when no row matched
        builder.getRawOne = async () =>
          Object.fromEntries(
            builderCalls
              .filter(({ method }) => ['select', 'addSelect'].includes(method))
              .map(({ args }) => [
                args[1] as MyMailCategory,
                presentCategories.length === 0
                  ? null
                  : presentCategories.includes(args[1] as MyMailCategory),
              ]),
          );
        builder.getRawMany = async () =>
          folderIdsWithIncomingMail.map((messageFolderId) => ({
            messageFolderId,
          }));

        return builder;
      },
    })),
  };
  const workspaceCacheService = {
    getOrRecompute: jest.fn(async () => ({
      flatFieldMetadataMaps: {
        byUniversalIdentifier: isCategoriesFieldActive
          ? {
              [WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER]: {
                isActive: true,
              },
            }
          : {},
      },
    })),
  };

  const service = new MyTimelineThreadsLabelService(
    workspaceOrmManager as never,
    workspaceCacheService as never,
    fakeCoreRepository(MESSAGE_CHANNELS) as never,
    fakeWorkspaceScopedRepository(MESSAGE_FOLDERS) as never,
  );

  return { service, calls };
};

const OWN_CHANNEL_IDS = ['channel-gmail', 'channel-other'];

describe('MyTimelineThreadsLabelService.getLabels', () => {
  it('should put «Несортированные» first and list only the categories that occur', async () => {
    const { service } = buildService({
      presentCategories: [MyMailCategory.UPDATES, MyMailCategory.SOCIAL],
    });

    const { categories } = await service.getLabels({
      workspaceId: WORKSPACE_ID,
      messageChannelIds: OWN_CHANNEL_IDS,
    });

    expect(categories).toEqual([
      MyMailCategory.PRIMARY,
      MyMailCategory.SOCIAL,
      MyMailCategory.UPDATES,
    ]);
  });

  it('should show no categories when no message has one', async () => {
    const { service } = buildService();

    const { categories } = await service.getLabels({
      workspaceId: WORKSPACE_ID,
      messageChannelIds: OWN_CHANNEL_IDS,
    });

    expect(categories).toEqual([]);
  });

  it('should find the categories with one query over own incoming mail', async () => {
    const { service, calls } = buildService({
      presentCategories: [MyMailCategory.PROMOTIONS],
    });

    await service.getLabels({
      workspaceId: WORKSPACE_ID,
      messageChannelIds: OWN_CHANNEL_IDS,
    });

    const categoryQueries = calls.filter((builderCalls) =>
      builderCalls.some(({ args }) =>
        args.some((arg) => String(arg).includes('bool_or')),
      ),
    );

    expect(categoryQueries).toHaveLength(1);
    expect(
      categoryQueries[0]
        .flatMap(({ args }) => args)
        .filter((arg) => typeof arg === 'object' && arg !== null),
    ).toEqual(
      expect.arrayContaining([
        { ownChannelIds: OWN_CHANNEL_IDS },
        { direction: 'INCOMING' },
      ]),
    );
  });

  it('should not read the category column before the field exists', async () => {
    const { service, calls } = buildService({ isCategoriesFieldActive: false });

    await service.getLabels({
      workspaceId: WORKSPACE_ID,
      messageChannelIds: OWN_CHANNEL_IDS,
    });

    expect(
      calls
        .flat()
        .flatMap(({ args }) => args.map(String))
        .join(' '),
    ).not.toContain('wschatMailCategories');
  });

  it('should list folders with incoming mail of own non-Gmail mailboxes only', async () => {
    const { service, calls } = buildService({
      folderIdsWithIncomingMail: ['folder-other-news', 'folder-other-inbox'],
    });

    const { folderNames } = await service.getLabels({
      workspaceId: WORKSPACE_ID,
      messageChannelIds: OWN_CHANNEL_IDS,
    });

    expect(folderNames).toEqual(['INBOX', 'News']);

    const folderQuery = calls.find((builderCalls) =>
      builderCalls.some(({ method }) => method === 'innerJoin'),
    );

    expect(
      folderQuery
        ?.flatMap(({ args }) => args)
        .filter((arg) => typeof arg === 'object' && arg !== null),
    ).toEqual(
      expect.arrayContaining([
        {
          folderIds: [
            'folder-other-inbox',
            'folder-other-news',
            'folder-other-empty',
          ],
        },
        { ownChannelIds: OWN_CHANNEL_IDS },
      ]),
    );
  });

  it('should return nothing for a member without a mailbox', async () => {
    const { service, calls } = buildService();

    expect(
      await service.getLabels({
        workspaceId: WORKSPACE_ID,
        messageChannelIds: [],
      }),
    ).toEqual({ categories: [], folderNames: [] });
    expect(calls).toEqual([]);
  });
});
