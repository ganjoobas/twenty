import { Logger } from '@nestjs/common';

import { WschatBridgeRolesService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-roles.service';

const buildService = (canAccessAllAgentChatChannels: boolean) => {
  const roleService = {
    getRoleByUniversalIdentifier: jest.fn().mockResolvedValue({
      id: 'member-role-id',
      canAccessAllAgentChatChannels,
    }),
    updateRole: jest.fn().mockResolvedValue(undefined),
  };

  return {
    service: new WschatBridgeRolesService(
      roleService as never,
      {} as never,
      {} as never,
      {} as never,
    ),
    roleService,
  };
};

describe('WschatBridgeRolesService.closeMemberAgentChatChannels', () => {
  it('switches off reading every agent chat channel on the Member role', async () => {
    const { service, roleService } = buildService(true);

    await expect(
      service.closeMemberAgentChatChannels('workspace-id'),
    ).resolves.toBe(true);
    expect(roleService.updateRole).toHaveBeenCalledWith({
      input: {
        id: 'member-role-id',
        update: { canAccessAllAgentChatChannels: false },
      },
      workspaceId: 'workspace-id',
    });
  });

  it('never throws: a failed update reports nothing fixed', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service, roleService } = buildService(true);

    roleService.updateRole.mockRejectedValueOnce(new Error('schema busy'));

    await expect(
      service.closeMemberAgentChatChannels('workspace-id'),
    ).resolves.toBe(false);
    jest.restoreAllMocks();
  });

  it('changes nothing when it is already off', async () => {
    const { service, roleService } = buildService(false);

    await expect(
      service.closeMemberAgentChatChannels('workspace-id'),
    ).resolves.toBe(false);
    expect(roleService.updateRole).not.toHaveBeenCalled();
  });
});
