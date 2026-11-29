// What one employee may see in WSChat, written by WSChat (PUT …/member-access); README, "Record visibility"
export type WschatMemberAccess = {
  membershipId: string;
  conversationsAllowed: boolean;
  // Absent in older payloads, read as false
  callsAllowed: boolean;
  seesAll: boolean;
  queueIds: string[];
  groupKeys: string[];
  groupWhitelist: string[] | null;
};

// One core.keyValuePair row per (workspace, CRM user), type CONFIG_VARIABLE; no row means nothing is visible
export const WSCHAT_BRIDGE_MEMBER_ACCESS_KEY = 'WSCHAT_MEMBER_ACCESS';

// Shared by every server and worker process, so a write is seen everywhere once the key is dropped
export const WSCHAT_BRIDGE_MEMBER_ACCESS_CACHE_TTL_MS = 60_000;

export const WSCHAT_BRIDGE_MEMBER_ACCESS_LIST_MAX_SIZE = 5000;

export const WSCHAT_BRIDGE_MEMBER_ACCESS_ID_MAX_LENGTH = 200;
