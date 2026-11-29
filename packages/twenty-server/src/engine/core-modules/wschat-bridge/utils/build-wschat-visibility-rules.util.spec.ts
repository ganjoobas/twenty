import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import {
  buildWschatCallVisibility,
  buildWschatConversationVisibility,
} from 'src/engine/core-modules/wschat-bridge/utils/build-wschat-visibility-rules.util';
import {
  evaluateWschatVisibility,
  renderWschatVisibilitySql,
} from 'src/engine/core-modules/wschat-bridge/utils/wschat-visibility-expression.util';

const ME = 'membership-me';

const ACCESS: WschatMemberAccess = {
  membershipId: ME,
  conversationsAllowed: true,
  callsAllowed: true,
  seesAll: false,
  queueIds: ['queue-1'],
  groupKeys: ['queue-1:waha'],
  groupWhitelist: null,
};

const PERSONAL = {
  wschatReady: true,
  wschatAssigneeId: null,
  wschatHandoffId: null,
  wschatQueueId: 'queue-2',
  wschatQueueOpen: false,
  wschatGroupKey: null,
  wschatContactKey: 'contact-1',
};

const GROUP = { ...PERSONAL, wschatGroupKey: 'queue-1:waha' };
const OPEN_IN_MY_QUEUE = { wschatQueueId: 'queue-1', wschatQueueOpen: true };

type Case = [
  string,
  Partial<WschatMemberAccess> | null,
  Record<string, unknown>,
  boolean,
];

const isConversationVisible = (
  accessOverride: Partial<WschatMemberAccess> | null,
  record: Record<string, unknown>,
) =>
  evaluateWschatVisibility(
    buildWschatConversationVisibility(
      accessOverride === null ? null : { ...ACCESS, ...accessOverride },
    ),
    record,
  );

describe('buildWschatConversationVisibility', () => {
  it.each<Case>([
    ['assigned to the employee', {}, { wschatAssigneeId: ME }, true],
    ['assigned to someone else', {}, { wschatAssigneeId: 'other' }, false],
    ['handed to the employee by the robot', {}, { wschatHandoffId: ME }, true],
    ['handed to someone else', {}, { wschatHandoffId: 'other' }, false],
    ['open in one of his queues', {}, OPEN_IN_MY_QUEUE, true],
    [
      'open in another queue',
      {},
      { wschatQueueId: 'queue-2', wschatQueueOpen: true },
      false,
    ],
    [
      'closed in one of his queues',
      {},
      { wschatQueueId: 'queue-1', wschatQueueOpen: false },
      false,
    ],
    [
      'queue state unknown (NULL)',
      {},
      { wschatQueueId: 'queue-1', wschatQueueOpen: null },
      false,
    ],
    [
      'open without a queue (NULL)',
      {},
      { wschatQueueId: null, wschatQueueOpen: true },
      false,
    ],
    ['not ready', {}, { wschatReady: false, wschatAssigneeId: ME }, false],
    [
      'readiness unknown (NULL)',
      {},
      { wschatReady: null, wschatAssigneeId: ME },
      false,
    ],
    [
      'conversations not allowed',
      { conversationsAllowed: false },
      { wschatAssigneeId: ME },
      false,
    ],
    ['someone else’s, employee sees all', { seesAll: true }, {}, true],
    [
      'not ready, employee sees all',
      { seesAll: true },
      { wschatReady: false },
      false,
    ],
    ['no access row', null, { wschatAssigneeId: ME }, false],
    [
      'empty membership id never matches an empty fact',
      { membershipId: '' },
      { wschatAssigneeId: '' },
      false,
    ],
    ['every fact missing', {}, { wschatReady: undefined }, false],
  ])('personal chat %s', (_, accessOverride, recordOverride, isVisible) => {
    expect(
      isConversationVisible(accessOverride, { ...PERSONAL, ...recordOverride }),
    ).toBe(isVisible);
  });

  it.each<Case>([
    ['of his group, open unassigned in his queue', {}, OPEN_IN_MY_QUEUE, true],
    ['of his group, assigned to him', {}, { wschatAssigneeId: ME }, true],
    ['of his group, handed to him', {}, { wschatHandoffId: ME }, true],
    [
      'of his group, assigned to a colleague',
      {},
      {
        ...OPEN_IN_MY_QUEUE,
        wschatAssigneeId: 'colleague',
        wschatQueueOpen: false,
      },
      false,
    ],
    [
      'of his group, closed',
      {},
      { wschatQueueId: 'queue-1', wschatQueueOpen: false },
      false,
    ],
    [
      'of his group, open in a queue he is not in',
      {},
      { wschatQueueId: 'queue-2', wschatQueueOpen: true },
      false,
    ],
    [
      'of another group, assigned to him',
      {},
      { wschatGroupKey: 'queue-2:waha', wschatAssigneeId: ME },
      false,
    ],
    [
      'of the same queue on another channel, assigned to him',
      {},
      { wschatGroupKey: 'queue-1:telegram', wschatAssigneeId: ME },
      false,
    ],
    [
      'of a group without a queue, assigned to him',
      {},
      { wschatGroupKey: ':waha', wschatAssigneeId: ME },
      false,
    ],
    [
      'employee sees all but lacks the group flag',
      { seesAll: true, groupKeys: [] },
      {},
      false,
    ],
    ['employee sees all and has the group flag', { seesAll: true }, {}, true],
    [
      'contact on the whitelist, open in his queue',
      { groupWhitelist: ['contact-1'] },
      OPEN_IN_MY_QUEUE,
      true,
    ],
    [
      'contact not on the whitelist, open in his queue',
      { groupWhitelist: ['contact-2'] },
      OPEN_IN_MY_QUEUE,
      false,
    ],
    [
      'empty whitelist (no group allowed), assigned to him',
      { groupWhitelist: [] },
      { wschatAssigneeId: ME },
      false,
    ],
    [
      'whitelist and no contact (NULL), assigned to him',
      { groupWhitelist: ['contact-1'] },
      { wschatContactKey: null, wschatAssigneeId: ME },
      false,
    ],
    [
      'of his group, not ready',
      {},
      { ...OPEN_IN_MY_QUEUE, wschatReady: false },
      false,
    ],
    [
      'of his group, conversations not allowed',
      { conversationsAllowed: false },
      OPEN_IN_MY_QUEUE,
      false,
    ],
  ])('group chat %s', (_, accessOverride, recordOverride, isVisible) => {
    expect(
      isConversationVisible(accessOverride, { ...GROUP, ...recordOverride }),
    ).toBe(isVisible);
  });

  it('renders the rule as SQL with the employee values bound', () => {
    expect(
      renderWschatVisibilitySql(
        buildWschatConversationVisibility({
          ...ACCESS,
          groupWhitelist: ['contact-1'],
        }),
        'conversation',
      ),
    ).toEqual({
      sql: '("conversation"."wschatReady" IS TRUE AND ("conversation"."wschatGroupKey" IS NULL OR ("conversation"."wschatGroupKey" = ANY(CAST(:wschatGroupKeys AS text[])) AND "conversation"."wschatContactKey" = ANY(CAST(:wschatGroupWhitelist AS text[])))) AND ("conversation"."wschatAssigneeId" = :wschatMembershipId OR "conversation"."wschatHandoffId" = :wschatMembershipId OR ("conversation"."wschatQueueOpen" IS TRUE AND "conversation"."wschatQueueId" = ANY(CAST(:wschatQueueIds AS text[])))))',
      parameters: {
        wschatGroupKeys: ['queue-1:waha'],
        wschatGroupWhitelist: ['contact-1'],
        wschatMembershipId: ME,
        wschatQueueIds: ['queue-1'],
      },
    });
  });

  it('keeps only personal chats in SQL for an employee without group flags', () => {
    expect(
      renderWschatVisibilitySql(
        buildWschatConversationVisibility({
          ...ACCESS,
          seesAll: true,
          groupKeys: [],
        }),
        'c',
      ),
    ).toEqual({
      sql: '("c"."wschatReady" IS TRUE AND "c"."wschatGroupKey" IS NULL)',
      parameters: {},
    });
  });

  it('renders a plain FALSE without an access row', () => {
    expect(
      renderWschatVisibilitySql(buildWschatConversationVisibility(null), 'c'),
    ).toEqual({ sql: 'FALSE', parameters: {} });
  });
});

describe('buildWschatCallVisibility', () => {
  it.each<Case>([
    ['the employee took part in', {}, { wschatViewerIds: ['x', ME] }, true],
    ['others took part in', {}, { wschatViewerIds: ['x'] }, false],
    ['nobody answered, open to all', {}, { wschatOpenToAll: true }, true],
    [
      'with no facts (NULL)',
      {},
      { wschatOpenToAll: null, wschatViewerIds: null },
      false,
    ],
    ['any, employee sees all', { seesAll: true }, {}, true],
    [
      'his, conversations not allowed (calls do not depend on it)',
      { conversationsAllowed: false },
      { wschatViewerIds: [ME] },
      true,
    ],
    [
      'open to all, calls not allowed',
      { callsAllowed: false },
      { wschatOpenToAll: true },
      false,
    ],
    [
      'his, calls not allowed',
      { callsAllowed: false },
      { wschatViewerIds: [ME] },
      false,
    ],
    [
      'any, sees all but calls not allowed',
      { callsAllowed: false, seesAll: true },
      {},
      false,
    ],
    ['open to all, no access row', null, { wschatOpenToAll: true }, false],
  ])('call %s', (_, accessOverride, record, isVisible) => {
    const access =
      accessOverride === null ? null : { ...ACCESS, ...accessOverride };

    expect(
      evaluateWschatVisibility(buildWschatCallVisibility(access), record),
    ).toBe(isVisible);
  });

  it('renders the rule as SQL', () => {
    expect(
      renderWschatVisibilitySql(buildWschatCallVisibility(ACCESS), 'call'),
    ).toEqual({
      sql: '("call"."wschatOpenToAll" IS TRUE OR "call"."wschatViewerIds" @> ARRAY[CAST(:wschatMembershipId AS text)])',
      parameters: { wschatMembershipId: ME },
    });
  });

  it('is always true for an employee who sees everything', () => {
    expect(buildWschatCallVisibility({ ...ACCESS, seesAll: true })).toEqual({
      kind: 'constant',
      value: true,
    });
  });
});
