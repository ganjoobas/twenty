import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';

// Resolved once per workspace context for a filtered employee; absent for everyone the filter does not apply to.
// access null: no row from WSChat, so nothing of the two objects is visible
export type WschatRecordVisibility = {
  access: WschatMemberAccess | null;
  conversationObjectMetadataId: string | undefined;
  callObjectMetadataId: string | undefined;
};
