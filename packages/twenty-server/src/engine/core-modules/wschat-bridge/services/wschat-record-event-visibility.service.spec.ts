import { type ObjectRecordEvent } from 'twenty-shared/database-events';

import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import {
  buildTestVisibility,
  findTestObject,
  flatFieldMetadataMaps,
  flatObjectMetadataMaps,
  MEMBER_ACCESS,
  OBJECT_IDS,
  TEST_WORKSPACE_ID,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { WschatRecordEventVisibilityService } from 'src/engine/core-modules/wschat-bridge/services/wschat-record-event-visibility.service';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';

const SUBSCRIBER = {
  type: 'user',
  workspace: { id: TEST_WORKSPACE_ID },
} as WorkspaceAuthContext;

const VISIBLE_CONVERSATION = {
  id: 'visible-conversation',
  wschatReady: true,
  wschatGroupKey: null,
  wschatContactKey: null,
  wschatHandoffId: null,
  wschatQueueOpen: false,
  wschatQueueId: null,
  wschatAssigneeId: MEMBER_ACCESS.membershipId,
};
const HIDDEN_CONVERSATION = {
  ...VISIBLE_CONVERSATION,
  id: 'hidden-conversation',
  wschatAssigneeId: 'someone-else',
};

const event = (properties: object): ObjectRecordEvent =>
  ({ eventId: 'e', recordId: 'r', properties }) as ObjectRecordEvent;

const buildService = ({
  visibility = buildTestVisibility(),
  visibleTargetIds = [],
  failResolution = false,
}: {
  visibility?: WschatRecordVisibility | null;
  visibleTargetIds?: string[];
  failResolution?: boolean;
} = {}) => {
  const find = jest
    .fn()
    .mockResolvedValue(visibleTargetIds.map((id) => ({ id })));
  const workspaceOrmManager = {
    executeInWorkspaceContext: jest.fn(async (work) => work()),
    getRepository: jest.fn(() => ({ find })),
  };
  const resolveSubscriberAuthContext = jest.fn(async () => {
    if (failResolution) {
      throw new Error('member removed');
    }

    return SUBSCRIBER;
  });
  const service = new WschatRecordEventVisibilityService(
    {
      resolve: jest.fn().mockResolvedValue(visibility ?? undefined),
    } as never,
    workspaceOrmManager as never,
  );

  return {
    filter: (objectMetadataId: string, events: ObjectRecordEvent[]) =>
      service.filterVisibleEvents({
        workspaceId: TEST_WORKSPACE_ID,
        objectMetadata: findTestObject(objectMetadataId),
        flatObjectMetadataMaps,
        flatFieldMetadataMaps,
        events,
        resolveSubscriberAuthContext,
      }),
    find,
    workspaceOrmManager,
    resolveSubscriberAuthContext,
  };
};

describe('WschatRecordEventVisibilityService', () => {
  it('delivers only the conversation events the employee may see', async () => {
    const { filter } = buildService();
    const created = event({ after: VISIBLE_CONVERSATION });

    await expect(
      filter(OBJECT_IDS.conversation, [
        created,
        event({ after: HIDDEN_CONVERSATION }),
      ]),
    ).resolves.toEqual([created]);
  });

  it('hides a conversation whose facts are missing from the event (fail closed)', async () => {
    const { filter } = buildService();
    const { wschatGroupKey: _groupKey, ...withoutGroupKey } =
      VISIBLE_CONVERSATION;

    await expect(
      filter(OBJECT_IDS.conversation, [event({ after: withoutGroupKey })]),
    ).resolves.toEqual([]);
  });

  it('gives each subscriber copies of the records, never the shared ones', async () => {
    const { filter } = buildService({ visibility: null });
    const shared = event({ after: { ...VISIBLE_CONVERSATION } });

    const [delivered] = await filter(OBJECT_IDS.person, [shared]);

    expect(delivered).toEqual(shared);
    expect(delivered).not.toBe(shared);
    expect((delivered.properties as { after: object }).after).not.toBe(
      (shared.properties as { after: object }).after,
    );
  });

  it('withholds an update that moves a conversation out of sight', async () => {
    const { filter } = buildService();

    await expect(
      filter(OBJECT_IDS.conversation, [
        event({ before: VISIBLE_CONVERSATION, after: HIDDEN_CONVERSATION }),
      ]),
    ).resolves.toEqual([]);
  });

  it('judges a destroyed record by its last state', async () => {
    const { filter } = buildService();
    const destroyed = event({ before: VISIBLE_CONVERSATION });

    await expect(filter(OBJECT_IDS.conversation, [destroyed])).resolves.toEqual(
      [destroyed],
    );
  });

  it('delivers call events by the call rule', async () => {
    const { filter } = buildService();
    const answered = event({
      after: {
        wschatOpenToAll: false,
        wschatViewerIds: [MEMBER_ACCESS.membershipId],
      },
    });

    await expect(
      filter(OBJECT_IDS.call, [
        answered,
        event({
          after: { wschatOpenToAll: false, wschatViewerIds: ['other'] },
        }),
      ]),
    ).resolves.toEqual([answered]);
  });

  it('delivers everything to a subscriber the rule does not apply to', async () => {
    const { filter } = buildService({ visibility: null });
    const events = [event({ after: HIDDEN_CONVERSATION })];

    await expect(filter(OBJECT_IDS.conversation, events)).resolves.toEqual(
      events,
    );
  });

  it('checks timeline activities against the conversations they point at, as the subscriber', async () => {
    const { filter, find, workspaceOrmManager } = buildService({
      visibleTargetIds: ['visible-conversation'],
    });
    const onPerson = event({
      after: {
        targetWschatConversationId: null,
        targetWschatCallId: null,
        targetPersonId: 'person',
      },
    });
    const withoutCallLink = event({
      after: { targetWschatConversationId: 'visible-conversation' },
    });

    await expect(
      filter(OBJECT_IDS.timelineActivity, [
        event({
          after: {
            targetWschatConversationId: 'visible-conversation',
            targetWschatCallId: null,
          },
        }),
        event({
          after: {
            targetWschatConversationId: 'hidden-conversation',
            targetWschatCallId: null,
          },
        }),
        onPerson,
        // A link stripped from the event counts as hidden
        withoutCallLink,
      ]),
    ).resolves.toEqual([
      event({
        after: {
          targetWschatConversationId: 'visible-conversation',
          targetWschatCallId: null,
        },
      }),
      onPerson,
    ]);
    expect(workspaceOrmManager.executeInWorkspaceContext).toHaveBeenCalledWith(
      expect.any(Function),
      SUBSCRIBER,
    );
    expect(workspaceOrmManager.getRepository).toHaveBeenCalledWith(
      'wschatConversation',
    );
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('leaves events of unrelated objects alone without resolving the subscriber', async () => {
    const { filter, resolveSubscriberAuthContext } = buildService();
    const events = [event({ after: { id: 'person' } })];

    await expect(filter(OBJECT_IDS.person, events)).resolves.toEqual(events);
    expect(resolveSubscriberAuthContext).not.toHaveBeenCalled();
  });

  it('withholds the events when the subscriber cannot be resolved', async () => {
    const { filter } = buildService({ failResolution: true });

    await expect(
      filter(OBJECT_IDS.conversation, [event({ after: VISIBLE_CONVERSATION })]),
    ).resolves.toEqual([]);
  });
});
