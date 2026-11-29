import {
  type PendingActivationUserWorkspaceAuthContext,
  type UserWorkspaceAuthContext,
  type WorkspaceAuthContext,
} from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import { WSCHAT_BRIDGE_COMPANY_ADMIN_ROLE } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-managed-roles.constant';
import { STANDARD_ROLE } from 'src/engine/workspace-manager/twenty-standard-application/constants/standard-role.constant';

const FULL_ACCESS_ROLE_UNIVERSAL_IDENTIFIERS = new Set<string>([
  STANDARD_ROLE.admin.universalIdentifier,
  WSCHAT_BRIDGE_COMPANY_ADMIN_ROLE.universalIdentifier,
]);

// API keys (WSChat's own among them), workflows and other applications, and the system are never filtered
export const isWschatVisibilityFilteredAuthContext = (
  authContext: WorkspaceAuthContext,
): authContext is
  | UserWorkspaceAuthContext
  | PendingActivationUserWorkspaceAuthContext =>
  authContext.type === 'user' || authContext.type === 'pendingActivationUser';

// An allow-list: the standard Admin (the service user) and our company admin; every other role, a custom one
// reading every record included, is filtered (README, "Record visibility")
export const isWschatFullAccessRole = (role: {
  universalIdentifier: string;
}): boolean =>
  FULL_ACCESS_ROLE_UNIVERSAL_IDENTIFIERS.has(role.universalIdentifier);
