import { WorkspaceActivationStatus } from 'twenty-shared/workspace';

import { WschatBridgeWorkspaceCreationService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-workspace-creation.service';

const WORKSPACE = {
  id: '11111111-1111-4111-8111-111111111111',
  subdomain: 'taxi555',
  activationStatus: WorkspaceActivationStatus.ACTIVE,
};

const SERVICE_USER = {
  id: 'service-user',
  email: 'crm-service@wschat.org',
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('WschatBridgeWorkspaceCreationService', () => {
  const workspaceSettingsService = {
    normalizeEmbeddingOriginsOrThrow: jest.fn((origins: string[]) => origins),
    enforceOwnedSettings: jest.fn(async () => ({})),
    updateCoreFields: jest.fn(async () => undefined),
    setEmbeddingOrigins: jest.fn(async () => undefined),
  };

  const service = new WschatBridgeWorkspaceCreationService(
    { count: jest.fn(async () => 0) } as never,
    { get: () => true } as never,
    {
      signUpOnNewWorkspace: jest.fn(async () => ({ workspace: WORKSPACE })),
    } as never,
    { activateWorkspace: jest.fn(async () => WORKSPACE) } as never,
    {} as never,
    { assertUsableOrThrow: jest.fn(async () => undefined) } as never,
    {
      assertNotServiceUserOrThrow: jest.fn(),
      findOrCreate: jest.fn(async () => SERVICE_USER),
    } as never,
    workspaceSettingsService as never,
    { ensure: jest.fn(async () => undefined) } as never,
    { closeMemberAgentChatChannels: jest.fn(async () => undefined) } as never,
    { upsertMember: jest.fn(async () => undefined) } as never,
    { completeAllSteps: jest.fn(async () => undefined) } as never,
    { ensure: jest.fn(async () => ({ dataModelReady: false })) } as never,
    { apply: jest.fn() } as never,
    { removeSampleRecords: jest.fn(async () => ({})) } as never,
    {
      deactivateFactoryWorkflows: jest.fn(async () => ({ deactivated: [] })),
    } as never,
    {
      findOrThrow: jest.fn(async () => WORKSPACE),
      buildUrl: () => 'https://taxi555.crm.example/',
    } as never,
    { store: jest.fn(async () => undefined) } as never,
  );

  it('starts the AI chat of a new workspace on the Smart mode and leaves the agents as upstream sets them', async () => {
    await service.createWorkspace({
      displayName: 'Taxi 555',
      subdomain: 'taxi555',
      admin: { email: 'boss@taxi555.kg', firstName: 'Aibek', lastName: '' },
    } as never);

    expect(workspaceSettingsService.updateCoreFields).toHaveBeenCalledTimes(1);
    expect(workspaceSettingsService.updateCoreFields).toHaveBeenCalledWith({
      workspaceId: WORKSPACE.id,
      fields: { aiChatModelTier: 'smart' },
    });
  });
});
