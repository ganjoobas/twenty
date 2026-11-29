import { isNonEmptyString } from '@sniptt/guards';
import { isDefined } from 'twenty-shared/utils';

import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import {
  WSCHAT_CALL_VISIBILITY_FIELDS,
  WSCHAT_CONVERSATION_VISIBILITY_FIELDS,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-fields.constant';
import {
  WSCHAT_VISIBILITY_FALSE,
  WSCHAT_VISIBILITY_TRUE,
  type WschatVisibilityExpression,
  wschatVisibilityAnd,
  wschatVisibilityInList,
  wschatVisibilityOr,
} from 'src/engine/core-modules/wschat-bridge/utils/wschat-visibility-expression.util';

const CONVERSATION = WSCHAT_CONVERSATION_VISIBILITY_FIELDS;
const CALL = WSCHAT_CALL_VISIBILITY_FIELDS;

const fact = (
  kind: 'isTrue' | 'isNull' | 'isNotNull',
  column: string,
): WschatVisibilityExpression => ({ kind, column });

const isMembership = (
  access: WschatMemberAccess,
  kind: 'equals' | 'listContains',
  column: string,
): WschatVisibilityExpression =>
  isNonEmptyString(access.membershipId)
    ? {
        kind,
        column,
        parameterName: 'wschatMembershipId',
        value: access.membershipId,
      }
    : WSCHAT_VISIBILITY_FALSE;

// README, "Record visibility": WSChat's own rule. Being in a group the employee may read is an extra condition,
// not another way in: an assigned, handed or queue-open chat is still required
export const buildWschatConversationVisibility = (
  access: WschatMemberAccess | null,
): WschatVisibilityExpression => {
  if (!isDefined(access) || !access.conversationsAllowed) {
    return WSCHAT_VISIBILITY_FALSE;
  }

  const allowedChat = wschatVisibilityOr(
    fact('isNull', CONVERSATION.groupKey),
    wschatVisibilityAnd(
      wschatVisibilityInList(
        CONVERSATION.groupKey,
        'wschatGroupKeys',
        access.groupKeys,
      ),
      access.groupWhitelist === null
        ? WSCHAT_VISIBILITY_TRUE
        : wschatVisibilityInList(
            CONVERSATION.contactKey,
            'wschatGroupWhitelist',
            access.groupWhitelist,
          ),
    ),
  );

  const reachingTheEmployee = access.seesAll
    ? WSCHAT_VISIBILITY_TRUE
    : wschatVisibilityOr(
        isMembership(access, 'equals', CONVERSATION.assigneeId),
        isMembership(access, 'equals', CONVERSATION.handoffId),
        wschatVisibilityAnd(
          fact('isTrue', CONVERSATION.queueOpen),
          wschatVisibilityInList(
            CONVERSATION.queueId,
            'wschatQueueIds',
            access.queueIds,
          ),
        ),
      );

  return wschatVisibilityAnd(
    fact('isTrue', CONVERSATION.ready),
    allowedChat,
    reachingTheEmployee,
  );
};

export const buildWschatCallVisibility = (
  access: WschatMemberAccess | null,
): WschatVisibilityExpression => {
  if (!isDefined(access) || !access.callsAllowed) {
    return WSCHAT_VISIBILITY_FALSE;
  }

  if (access.seesAll) {
    return WSCHAT_VISIBILITY_TRUE;
  }

  return wschatVisibilityOr(
    fact('isTrue', CALL.openToAll),
    isMembership(access, 'listContains', CALL.viewerIds),
  );
};
