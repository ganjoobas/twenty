import { WorkspaceDiscoverability } from 'src/engine/core-modules/workspace/types/workspace-discoverability.type';
import { WschatBridgeWorkspaceSettingsService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-workspace-settings.service';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_ROLE_ID = '20202020-0000-4000-8000-000000000001';

describe('WschatBridgeWorkspaceSettingsService', () => {
  const workspaceService = { updateWorkspaceById: jest.fn(async () => ({})) };

  const service = new WschatBridgeWorkspaceSettingsService(
    {
      findOneByOrFail: jest.fn(async () => ({
        id: WORKSPACE_ID,
        isPasswordAuthEnabled: true,
        isPublicInviteLinkEnabled: false,
        isGoogleAuthEnabled: false,
        isMicrosoftAuthEnabled: false,
        allowImpersonation: false,
        isTwoFactorAuthenticationEnforced: false,
        editableProfileFields: null,
        workspaceDiscoverability: WorkspaceDiscoverability.HIDDEN,
        defaultRoleId: MEMBER_ROLE_ID,
        aiChatModelTier: 'fast',
        aiAgentModelTier: 'fast',
      })),
    } as never,
    { findOne: jest.fn(async () => ({ id: 'user-workspace' })) } as never,
    workspaceService as never,
    {
      resolveMemberRoleIdOrThrow: jest.fn(async () => MEMBER_ROLE_ID),
    } as never,
  );

  it('enforce repairs sign-in drift and leaves the AI modes the company chose', async () => {
    await expect(service.enforceOwnedSettings(WORKSPACE_ID)).resolves.toEqual({
      settingsFixed: ['isPasswordAuthEnabled'],
      iframeMediaPermissions: 0,
    });

    expect(workspaceService.updateWorkspaceById).toHaveBeenCalledWith({
      payload: { isPasswordAuthEnabled: false, id: WORKSPACE_ID },
      userWorkspaceId: 'user-workspace',
    });
  });
});
