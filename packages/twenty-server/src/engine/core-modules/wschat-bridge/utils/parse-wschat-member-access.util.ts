import { isArray, isBoolean, isNull, isObject, isString } from '@sniptt/guards';

import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';

const isStringList = (value: unknown): value is string[] =>
  isArray(value) && value.every(isString);

// A stored row that is not exactly this shape counts as no row: the employee sees nothing rather than too much
export const parseWschatMemberAccess = (
  value: unknown,
): WschatMemberAccess | null => {
  if (!isObject(value)) {
    return null;
  }

  const {
    membershipId,
    conversationsAllowed,
    callsAllowed = false,
    seesAll,
    queueIds,
    groupKeys,
    groupWhitelist,
  } = value as Record<string, unknown>;

  if (
    !isString(membershipId) ||
    !isBoolean(conversationsAllowed) ||
    !isBoolean(callsAllowed) ||
    !isBoolean(seesAll) ||
    !isStringList(queueIds) ||
    !isStringList(groupKeys) ||
    !(isNull(groupWhitelist) || isStringList(groupWhitelist))
  ) {
    return null;
  }

  return {
    membershipId,
    conversationsAllowed,
    callsAllowed,
    seesAll,
    queueIds,
    groupKeys,
    groupWhitelist,
  };
};
