import { Logger } from '@nestjs/common';

import { type ObjectRecordEvent } from 'twenty-shared/database-events';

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
import { ObjectRecordEventPublisher } from 'src/engine/subscriptions/object-record-event/object-record-event-publisher';

// The hook in ObjectRecordEventPublisher.processObjectRecordStreamEvents (WSCHAT.md): a subscribed employee's
// stream never receives a hidden conversation's event
const VISIBLE = {
  id: 'visible',
  wschatReady: true,
  wschatAssigneeId: MEMBER_ACCESS.membershipId,
};
const HIDDEN = { id: 'hidden', wschatReady: true, wschatAssigneeId: 'other' };

const publishToStream = async (
  visibility: WschatRecordVisibility | undefined,
) => {
  const publishToEventStream = jest.fn().mockResolvedValue(undefined);
  const subscriberAuthContext = {
    type: 'user',
    workspace: { id: TEST_WORKSPACE_ID },
  };
  const publisher = new ObjectRecordEventPublisher(
    { publishToEventStream } as never,
    {
      getActiveStreamIds: jest.fn().mockResolvedValue(['stream-1']),
      getStreamsData: jest.fn().mockResolvedValue(
        new Map([
          [
            'stream-1',
            {
              authContext: {
                userWorkspaceId: 'user-workspace-id',
                workspaceMemberId: 'workspace-member-id',
              },
              queries: {
                'query-1': { objectNameSingular: 'wschatConversation' },
              },
            },
          ],
        ]),
      ),
      removeFromActiveStreams: jest.fn().mockResolvedValue(undefined),
    } as never,
    {
      getOrRecompute: jest.fn().mockResolvedValue({
        flatFieldMetadataMaps,
        flatFieldMetadataOptionMaps: { byUniversalIdentifier: {} },
        flatObjectMetadataMaps,
        flatWorkspaceMemberMaps: { byId: {} },
      }),
    } as never,
    {} as never,
    // Relation enrichment is best effort and skipped here
    {
      getOrRecomputeManyOrAllFlatEntityMaps: jest
        .fn()
        .mockRejectedValue(new Error('not needed')),
    } as never,
    {} as never,
    {
      filterReadableEvents: jest.fn(
        async ({ eventBatch }) => eventBatch.events,
      ),
    } as never,
    {} as never,
    { resolve: jest.fn().mockResolvedValue(subscriberAuthContext) } as never,
    new WschatRecordEventVisibilityService(
      { resolve: jest.fn().mockResolvedValue(visibility) } as never,
      {} as never,
    ),
  );

  await publisher.publish({
    name: 'wschatConversation.updated',
    workspaceId: TEST_WORKSPACE_ID,
    objectMetadata: findTestObject(OBJECT_IDS.conversation),
    events: [VISIBLE, HIDDEN].map(
      (after) =>
        ({
          eventId: after.id,
          recordId: after.id,
          properties: { before: after, after, updatedFields: [], diff: {} },
        }) as ObjectRecordEvent,
    ),
  });

  return publishToEventStream.mock.calls.flatMap(
    ([{ payload }]) =>
      payload.objectRecordEventsWithQueryIds.map(
        ({ objectRecordEvent }: { objectRecordEvent: { recordId: string } }) =>
          objectRecordEvent.recordId,
      ) as string[],
  );
};

describe('WSChat record visibility in realtime record events', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation());
  afterEach(() => jest.restoreAllMocks());

  it("keeps a hidden conversation's change away from the employee's stream", async () => {
    await expect(publishToStream(buildTestVisibility())).resolves.toEqual([
      'visible',
    ]);
  });

  it('streams every change to a subscriber the rule does not apply to', async () => {
    await expect(publishToStream(undefined)).resolves.toEqual([
      'visible',
      'hidden',
    ]);
  });
});
