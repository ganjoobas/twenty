import {
  MessageChannelType,
  MessageChannelVisibility,
  MessageParticipantRole,
} from 'twenty-shared/types';
import { FindOperator } from 'typeorm';

import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { MyTimelineThreadsBox } from 'src/engine/core-modules/messaging/dtos/my-timeline-threads-box.enum';
import { MyTimelineThreadsLabelService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-label.service';
import { MyTimelineThreadsTrashService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-trash.service';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import { WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_WORKSPACE_ID = '22222222-2222-4222-8222-222222222222';
const ME = 'user-workspace-me';
const COLLEAGUE = 'user-workspace-colleague';

const CONNECTED_ACCOUNTS = [
  {
    id: 'account-me',
    workspaceId: WORKSPACE_ID,
    userWorkspaceId: ME,
    handle: 'Me@Company.com',
    handleAliases: ['sales@company.com'],
    provider: 'imap_smtp_caldav',
    applicationId: null,
  },
  {
    id: 'account-colleague',
    workspaceId: WORKSPACE_ID,
    userWorkspaceId: COLLEAGUE,
    handle: 'colleague@company.com',
    handleAliases: null,
    provider: 'google',
    applicationId: null,
  },
  // Same member id in another workspace: must never be taken for his mailbox here
  {
    id: 'account-elsewhere',
    workspaceId: OTHER_WORKSPACE_ID,
    userWorkspaceId: ME,
    handle: 'me@elsewhere.com',
    handleAliases: null,
    provider: 'google',
    applicationId: null,
  },
];

const MESSAGE_CHANNELS = [
  {
    id: 'channel-me-email',
    workspaceId: WORKSPACE_ID,
    connectedAccountId: 'account-me',
    type: MessageChannelType.EMAIL,
    handle: 'me@company.com',
    visibility: MessageChannelVisibility.METADATA,
  },
  {
    id: 'channel-me-app',
    workspaceId: WORKSPACE_ID,
    connectedAccountId: 'account-me',
    type: MessageChannelType.APP,
    handle: 'me',
    visibility: MessageChannelVisibility.SHARE_EVERYTHING,
  },
  {
    id: 'channel-colleague',
    workspaceId: WORKSPACE_ID,
    connectedAccountId: 'account-colleague',
    type: MessageChannelType.EMAIL,
    handle: 'colleague@company.com',
    visibility: MessageChannelVisibility.SHARE_EVERYTHING,
  },
  {
    id: 'channel-elsewhere',
    workspaceId: OTHER_WORKSPACE_ID,
    connectedAccountId: 'account-elsewhere',
    type: MessageChannelType.EMAIL,
    handle: 'me@elsewhere.com',
    visibility: MessageChannelVisibility.SHARE_EVERYTHING,
  },
];

const MESSAGE_FOLDERS = [
  {
    id: 'folder-me-inbox',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-me-email',
    name: 'INBOX',
  },
  {
    id: 'folder-colleague-inbox',
    workspaceId: WORKSPACE_ID,
    messageChannelId: 'channel-colleague',
    name: 'INBOX',
  },
];

// Evaluates TypeORM `where` objects (equality and In) against fixture rows, like the database would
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

type RecordedCall = { method: string; args: unknown[] };

const recordingQueryBuilder = (
  calls: RecordedCall[],
  results: { count?: number; rows?: unknown[] },
) => {
  const builder: Record<string, unknown> = {};

  for (const method of [
    'select',
    'addSelect',
    'innerJoin',
    'leftJoin',
    'andWhere',
    'groupBy',
    'orderBy',
    'addOrderBy',
    'distinctOn',
    'offset',
    'limit',
    'withDeleted',
  ]) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });

      return builder;
    };
  }
  builder.getCount = async () => results.count ?? 0;
  builder.getRawMany = async () => results.rows ?? [];

  return builder;
};

const buildService = ({
  threadCount = 0,
  threadRows = [] as { id: string }[],
  statsRows = [] as unknown[],
  lastMessageRows = [] as unknown[],
  participantRows = [] as unknown[],
  isCategoriesFieldActive = false,
} = {}) => {
  const builders: Record<string, RecordedCall[][]> = {};
  const resultsByRepository: Record<
    string,
    { count?: number; rows?: unknown[] }[]
  > = {
    // First builder counts, the second lists the page
    messageThread: [{ count: threadCount }, { rows: threadRows }],
    // Stats first, then the last message of each thread
    message: [{ rows: statsRows }, { rows: lastMessageRows }],
    messageParticipant: [{ rows: participantRows }],
  };

  const workspaceOrmManager = {
    executeInWorkspaceContext: jest.fn(async (callback: () => unknown) =>
      callback(),
    ),
    getRepositoryWithoutPermissionChecks: jest.fn((name: string) => ({
      createQueryBuilder: () => {
        const calls: RecordedCall[] = [];

        builders[name] = [...(builders[name] ?? []), calls];

        return recordingQueryBuilder(
          calls,
          resultsByRepository[name][builders[name].length - 1] ?? {},
        );
      },
    })),
  };

  const channelsWithAccounts = MESSAGE_CHANNELS.map((channel) => ({
    ...channel,
    connectedAccount: CONNECTED_ACCOUNTS.find(
      ({ id }) => id === channel.connectedAccountId,
    ),
  }));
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

  const service = new MyTimelineThreadsService(
    workspaceOrmManager as never,
    fakeCoreRepository(MESSAGE_CHANNELS) as never,
    fakeCoreRepository(CONNECTED_ACCOUNTS) as never,
    new MyTimelineThreadsLabelService(
      workspaceOrmManager as never,
      workspaceCacheService as never,
      fakeCoreRepository(channelsWithAccounts) as never,
      fakeWorkspaceScopedRepository(MESSAGE_FOLDERS) as never,
    ),
    new MyTimelineThreadsTrashService(workspaceOrmManager as never),
  );

  return { service, builders, workspaceOrmManager };
};

const boundParameters = (calls: RecordedCall[]) =>
  calls.flatMap(({ args }) =>
    args.filter(
      (arg): arg is Record<string, unknown> =>
        typeof arg === 'object' && arg !== null,
    ),
  );

const boundChannelIds = (calls: RecordedCall[]) =>
  boundParameters(calls).flatMap((parameters) =>
    Object.entries(parameters)
      .filter(([key]) => key.endsWith('ChannelIds'))
      .flatMap(([, value]) => value as string[]),
  );

describe('MyTimelineThreadsService', () => {
  it('should resolve only the caller own mail channels of this workspace', async () => {
    const { service } = buildService();

    const channels = await service.findOwnMailChannels({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
    });

    expect(channels.messageChannelIds).toEqual(['channel-me-email']);
    expect([...channels.ownHandles].sort()).toEqual([
      'me@company.com',
      'sales@company.com',
    ]);
    expect(channels.channelByMessageChannelId.get('channel-me-email')).toEqual({
      type: MessageChannelType.EMAIL,
      provider: 'imap_smtp_caldav',
      applicationId: null,
      conversationStyle: null,
    });
  });

  it('should query threads through the caller channels only, never a colleague one shared with everyone', async () => {
    const { service, builders } = buildService({
      threadCount: 1,
      threadRows: [{ id: 'thread-1' }],
    });

    await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
    });

    const allCalls = Object.values(builders).flat();

    expect(allCalls.length).toBeGreaterThan(0);
    for (const calls of [...builders.messageThread, ...builders.message]) {
      const channelIds = boundChannelIds(calls);

      expect(channelIds.length).toBeGreaterThan(0);
      expect(new Set(channelIds)).toEqual(new Set(['channel-me-email']));
    }
  });

  it('should return nothing and run no query for a member without a mailbox here', async () => {
    const { service, workspaceOrmManager } = buildService();

    const result = await service.getMyTimelineThreads({
      userWorkspaceId: COLLEAGUE,
      workspaceId: OTHER_WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
    });

    expect(result).toEqual({ totalNumberOfThreads: 0, timelineThreads: [] });
    expect(
      workspaceOrmManager.getRepositoryWithoutPermissionChecks,
    ).not.toHaveBeenCalled();
  });

  it.each([
    [MyTimelineThreadsBox.INBOX, 'INCOMING'],
    [MyTimelineThreadsBox.SENT, 'OUTGOING'],
  ])(
    'should keep %s to threads with an own message of direction %s, counted and listed alike',
    async (box, direction) => {
      const { service, builders } = buildService();

      await service.getMyTimelineThreads({
        userWorkspaceId: ME,
        workspaceId: WORKSPACE_ID,
        page: 1,
        pageSize: 20,
        box,
      });

      const [countCalls, listCalls] = builders.messageThread;

      for (const calls of [countCalls, listCalls]) {
        expect(boundParameters(calls)).toContainEqual(
          expect.objectContaining({
            boxDirection: direction,
            boxChannelIds: ['channel-me-email'],
          }),
        );
      }
    },
  );

  it('should not filter by direction in ALL', async () => {
    const { service, builders } = buildService();

    await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
    });

    const parameters = builders.messageThread.flatMap(boundParameters);

    expect(parameters.some((parameter) => 'boxDirection' in parameter)).toBe(
      false,
    );
  });

  it('should page newest first with the requested size', async () => {
    const { service, builders } = buildService({ threadCount: 75 });

    const result = await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 3,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
    });

    const listCalls = builders.messageThread[1];

    expect(listCalls).toContainEqual({
      method: 'orderBy',
      args: ['max_received_at', 'DESC', 'NULLS LAST'],
    });
    expect(listCalls).toContainEqual({
      method: 'addOrderBy',
      args: ['messageThread.id', 'ASC'],
    });
    expect(listCalls).toContainEqual({ method: 'offset', args: [40] });
    expect(listCalls).toContainEqual({ method: 'limit', args: [20] });
    expect(result.totalNumberOfThreads).toBe(75);
  });

  it('should search every word, escaped, within own messages', async () => {
    const { service, builders } = buildService();

    await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
      search: '  invoice 50% ',
    });

    for (const calls of builders.messageThread) {
      expect(boundParameters(calls)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ searchWord0: '%invoice%' }),
          expect.objectContaining({
            searchWord1: '%50\\%%',
            searchChannelIds: ['channel-me-email'],
          }),
        ]),
      );
    }
  });

  it('should search at most five words', async () => {
    const { service, builders } = buildService();

    await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
      search: 'one two three four five six seven',
    });

    const searchKeys = boundParameters(builders.messageThread[0]).flatMap(
      (parameters) =>
        Object.keys(parameters).filter((key) => key.startsWith('searchWord')),
    );

    expect(searchKeys).toEqual([
      'searchWord0',
      'searchWord1',
      'searchWord2',
      'searchWord3',
      'searchWord4',
    ]);
  });

  it('should count per thread and read the text of the last own message only', async () => {
    const { service, builders } = buildService({
      threadCount: 1,
      threadRows: [{ id: 'thread-1' }],
    });

    await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
    });

    const [statsCalls, lastMessageCalls] = builders.message;
    const selects = (calls: RecordedCall[]) =>
      calls
        .filter(({ method }) => method === 'select' || method === 'addSelect')
        .map(({ args }) => args[0] as string);

    expect(selects(statsCalls)).toContain('COUNT(DISTINCT message.id)');
    expect(selects(statsCalls).join(' ')).not.toContain('message.text');
    expect(statsCalls).toContainEqual({
      method: 'groupBy',
      args: ['message.messageThreadId'],
    });
    expect(selects(lastMessageCalls)).toContain('LEFT(message.text, 1120)');
    expect(lastMessageCalls).toContainEqual({
      method: 'distinctOn',
      args: [['message.messageThreadId']],
    });
    expect(lastMessageCalls).toContainEqual({
      method: 'addOrderBy',
      args: ['message.receivedAt', 'DESC', 'NULLS LAST'],
    });
  });

  it('should summarise the page from own messages with the other party', async () => {
    const { service } = buildService({
      threadCount: 1,
      threadRows: [{ id: 'thread-1' }],
      statsRows: [
        {
          messageThreadId: 'thread-1',
          messageCount: '2',
          firstSubject: 'Offer',
        },
      ],
      lastMessageRows: [
        {
          id: 'message-2',
          messageThreadId: 'thread-1',
          messageChannelId: 'channel-me-email',
          subject: 'Re: Offer',
          text: 'Thanks,\n  see you',
          receivedAt: new Date('2026-11-30T10:00:00Z'),
          isDraft: false,
          direction: 'OUTGOING',
        },
      ],
      participantRows: [
        {
          messageId: 'message-2',
          role: MessageParticipantRole.FROM,
          handle: 'me@company.com',
          displayName: 'Me',
          personId: null,
          workspaceMemberId: 'member-me',
          personFirstName: null,
          personLastName: null,
          memberFirstName: 'Roman',
          memberLastName: null,
        },
        {
          messageId: 'message-2',
          role: MessageParticipantRole.TO,
          handle: 'client@example.com',
          displayName: 'client@example.com',
          personId: null,
          workspaceMemberId: null,
          personFirstName: null,
          personLastName: null,
          memberFirstName: null,
          memberLastName: null,
        },
      ],
    });

    const result = await service.getMyTimelineThreads({
      userWorkspaceId: ME,
      workspaceId: WORKSPACE_ID,
      page: 1,
      pageSize: 20,
      box: MyTimelineThreadsBox.ALL,
    });

    expect(result.timelineThreads).toEqual([
      expect.objectContaining({
        id: 'thread-1',
        subject: 'Offer',
        lastMessageBody: 'Thanks, see you',
        lastMessageDirection: 'OUTGOING',
        numberOfMessagesInThread: 2,
        counterpart: expect.objectContaining({
          handle: 'client@example.com',
          displayName: 'client@example.com',
        }),
        counterpartCount: 1,
        channel: expect.objectContaining({ provider: 'imap_smtp_caldav' }),
      }),
    ]);
  });

  describe('label filter', () => {
    const getInbox = (
      service: MyTimelineThreadsService,
      label: { category?: MyMailCategory; folderName?: string },
    ) =>
      service.getMyTimelineThreads({
        userWorkspaceId: ME,
        workspaceId: WORKSPACE_ID,
        page: 1,
        pageSize: 20,
        box: MyTimelineThreadsBox.INBOX,
        ...label,
      });

    it('should keep a category to the caller own incoming messages, counted and listed alike', async () => {
      const { service, builders } = buildService({
        isCategoriesFieldActive: true,
      });

      await getInbox(service, { category: MyMailCategory.PROMOTIONS });

      for (const calls of builders.messageThread) {
        expect(boundParameters(calls)).toContainEqual({
          labelChannelIds: ['channel-me-email'],
          labelDirection: 'INCOMING',
          labelCategory: 'promotions',
        });
      }
    });

    it('should let «Несортированные» take unchecked and uncategorised mail too', async () => {
      const { service, builders } = buildService({
        isCategoriesFieldActive: true,
      });

      await getInbox(service, { category: MyMailCategory.PRIMARY });

      const conditions = builders.messageThread[0]
        .filter(({ method }) => method === 'andWhere')
        .map(({ args }) => String(args[0]));

      expect(
        conditions.some(
          (condition) =>
            condition.includes('"wschatMailCategories" IS NULL') &&
            condition.includes('cardinality('),
        ),
      ).toBe(true);
    });

    it('should never read the category column while the field does not exist', async () => {
      const { service, builders } = buildService();

      await getInbox(service, { category: MyMailCategory.PRIMARY });

      const promotions = await getInbox(service, {
        category: MyMailCategory.PROMOTIONS,
      });

      const conditions = Object.values(builders)
        .flat(2)
        .flatMap(({ args }) => args.map(String));

      expect(
        conditions.some((condition) =>
          condition.includes('wschatMailCategories'),
        ),
      ).toBe(false);
      expect(promotions).toEqual({
        totalNumberOfThreads: 0,
        timelineThreads: [],
      });
    });

    it('should find a folder by name among the caller own mailboxes only', async () => {
      const { service, builders } = buildService();

      await getInbox(service, { folderName: 'INBOX' });

      for (const calls of builders.messageThread) {
        expect(boundParameters(calls)).toContainEqual(
          expect.objectContaining({
            labelChannelIds: ['channel-me-email'],
            labelFolderIds: ['folder-me-inbox'],
          }),
        );
      }
    });

    it('should return nothing for a folder name the caller does not have', async () => {
      const { service, workspaceOrmManager } = buildService();

      const result = await getInbox(service, { folderName: 'Archive' });

      expect(result).toEqual({ totalNumberOfThreads: 0, timelineThreads: [] });
      expect(
        workspaceOrmManager.getRepositoryWithoutPermissionChecks,
      ).not.toHaveBeenCalled();
    });
  });

  describe('«Корзина»', () => {
    const conditionsOf = (calls: RecordedCall[]) =>
      calls
        .filter(({ method }) => method === 'andWhere')
        .map(({ args }) => String(args[0]));

    it('should list only threads with an own deleted link of a living message', async () => {
      const { service, builders } = buildService({
        threadCount: 1,
        threadRows: [{ id: 'thread-1' }],
        isCategoriesFieldActive: true,
      });

      await service.getMyTimelineThreads({
        userWorkspaceId: ME,
        workspaceId: WORKSPACE_ID,
        page: 1,
        pageSize: 20,
        box: MyTimelineThreadsBox.TRASH,
        search: 'invoice',
        category: MyMailCategory.PROMOTIONS,
      });

      const [countCalls, listCalls] = builders.messageThread;

      expect(conditionsOf(countCalls)[0]).toContain(
        '"boxAssociation"."deletedAt" IS NOT NULL',
      );
      expect(conditionsOf(listCalls)).toEqual(
        expect.arrayContaining([
          'messageThread.deletedAt IS NULL',
          'ownMessages.deletedAt IS NULL',
          'ownAssociations.deletedAt IS NOT NULL',
        ]),
      );
      for (const calls of [...builders.messageThread, ...builders.message]) {
        expect(new Set(boundChannelIds(calls))).toEqual(
          new Set(['channel-me-email']),
        );
      }
      for (const calls of builders.message) {
        expect(calls).toContainEqual({ method: 'withDeleted', args: [] });
        expect(conditionsOf(calls)).toEqual(
          expect.arrayContaining([
            'message.deletedAt IS NULL',
            'association.deletedAt IS NOT NULL',
          ]),
        );
      }

      const allConditions = Object.values(builders)
        .flat(2)
        .flatMap(({ args }) => args.map(String));

      expect(
        allConditions.some((condition) =>
          condition.includes('"searchAssociation"."deletedAt" IS NOT NULL'),
        ),
      ).toBe(true);
      // The inbox's sorting has no meaning in the trash
      expect(
        allConditions.some((condition) =>
          condition.includes('wschatMailCategories'),
        ),
      ).toBe(false);
    });

    it.each([
      MyTimelineThreadsBox.ALL,
      MyTimelineThreadsBox.INBOX,
      MyTimelineThreadsBox.SENT,
    ])('should keep deleted links out of %s', async (box) => {
      const { service, builders } = buildService({
        threadCount: 1,
        threadRows: [{ id: 'thread-1' }],
      });

      await service.getMyTimelineThreads({
        userWorkspaceId: ME,
        workspaceId: WORKSPACE_ID,
        page: 1,
        pageSize: 20,
        box,
        search: 'invoice',
      });

      const allCalls = Object.values(builders).flat(2);

      expect(allCalls.some(({ method }) => method === 'withDeleted')).toBe(
        false,
      );
      expect(
        allCalls
          .flatMap(({ args }) => args.map(String))
          .some((condition) => condition.includes('IS NOT NULL')),
      ).toBe(false);
    });
  });
});
