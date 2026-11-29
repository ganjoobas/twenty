import { Logger } from '@nestjs/common';

import { MEMBER_ROLE_UNIVERSAL_IDENTIFIER } from 'twenty-shared/constants';

import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import {
  flatObjectMetadataMaps,
  MEMBER_ACCESS,
  OBJECT_IDS,
  TEST_WORKSPACE_ID,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { WSCHAT_BRIDGE_COMPANY_ADMIN_ROLE } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-managed-roles.constant';
import { WschatRecordVisibilityService } from 'src/engine/core-modules/wschat-bridge/services/wschat-record-visibility.service';
import { createEmptyFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/constant/create-empty-flat-entity-maps.constant';
import { STANDARD_ROLE } from 'src/engine/workspace-manager/twenty-standard-application/constants/standard-role.constant';

const ROLES = {
  admin: {
    universalIdentifier: STANDARD_ROLE.admin.universalIdentifier,
    canReadAllObjectRecords: true,
  },
  companyAdmin: {
    universalIdentifier: WSCHAT_BRIDGE_COMPANY_ADMIN_ROLE.universalIdentifier,
    canReadAllObjectRecords: true,
  },
  member: {
    universalIdentifier: MEMBER_ROLE_UNIVERSAL_IDENTIFIER,
    canReadAllObjectRecords: true,
  },
  customReadAll: {
    universalIdentifier: 'custom-read-all',
    canReadAllObjectRecords: true,
  },
  customRestricted: {
    universalIdentifier: 'custom-restricted',
    canReadAllObjectRecords: false,
  },
} as const;

type RoleName = keyof typeof ROLES;

const flatRoleMaps = {
  byUniversalIdentifier: Object.fromEntries(
    Object.entries(ROLES).map(([name, role]) => [
      role.universalIdentifier,
      { id: `${name}-role-id`, ...role },
    ]),
  ),
  universalIdentifierById: Object.fromEntries(
    Object.entries(ROLES).map(([name, role]) => [
      `${name}-role-id`,
      role.universalIdentifier,
    ]),
  ),
  universalIdentifiersByApplicationId: {},
};

const userContext = (
  type: 'user' | 'pendingActivationUser' = 'user',
): WorkspaceAuthContext =>
  ({
    type,
    workspace: { id: TEST_WORKSPACE_ID },
    userWorkspaceId: 'user-workspace-id',
    user: { id: 'user-id' },
  }) as WorkspaceAuthContext;

const buildService = ({
  roleName,
  storedAccess = MEMBER_ACCESS,
}: {
  roleName?: RoleName;
  storedAccess?: typeof MEMBER_ACCESS | null;
}) => {
  const getOrRecompute = jest.fn().mockResolvedValue({
    userWorkspaceRoleMap: {
      'user-workspace-id':
        roleName === undefined ? [] : [`${roleName}-role-id`],
    },
    flatRoleMaps,
  });
  const find = jest.fn().mockResolvedValue(storedAccess);

  return {
    service: new WschatRecordVisibilityService(
      { getOrRecompute } as never,
      { find } as never,
    ),
    getOrRecompute,
    find,
  };
};

describe('WschatRecordVisibilityService', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation());
  afterEach(() => jest.restoreAllMocks());

  it.each<RoleName>(['admin', 'companyAdmin'])(
    'does not filter an employee with the %s role',
    async (roleName) => {
      const { service, find } = buildService({ roleName });

      await expect(
        service.resolve({ authContext: userContext(), flatObjectMetadataMaps }),
      ).resolves.toBeUndefined();
      expect(find).not.toHaveBeenCalled();
    },
  );

  it.each<RoleName | undefined>([
    'member',
    'customReadAll',
    'customRestricted',
    undefined,
  ])(
    'filters an employee with the %s role by his stored access',
    async (roleName) => {
      const { service, find } = buildService({ roleName });

      await expect(
        service.resolve({ authContext: userContext(), flatObjectMetadataMaps }),
      ).resolves.toEqual({
        access: MEMBER_ACCESS,
        conversationObjectMetadataId: OBJECT_IDS.conversation,
        callObjectMetadataId: OBJECT_IDS.call,
      });
      expect(find).toHaveBeenCalledWith(TEST_WORKSPACE_ID, 'user-id');
    },
  );

  it('filters an employee without an access row down to nothing', async () => {
    const { service } = buildService({
      roleName: 'member',
      storedAccess: null,
    });

    await expect(
      service.resolve({
        authContext: userContext('pendingActivationUser'),
        flatObjectMetadataMaps,
      }),
    ).resolves.toMatchObject({ access: null });
  });

  it.each([
    ['an API key (WSChat’s own included)', { type: 'apiKey', apiKey: {} }],
    ['the system', { type: 'system' }],
    ['a workflow or another application', { type: 'application' }],
  ])('does not filter %s', async (_, context) => {
    const { service, getOrRecompute } = buildService({ roleName: 'member' });

    await expect(
      service.resolve({
        authContext: {
          ...context,
          workspace: { id: TEST_WORKSPACE_ID },
        } as WorkspaceAuthContext,
        flatObjectMetadataMaps,
      }),
    ).resolves.toBeUndefined();
    expect(getOrRecompute).not.toHaveBeenCalled();
  });

  it('looks the employee up once per auth context (once per request)', async () => {
    const { service, find, getOrRecompute } = buildService({
      roleName: 'member',
    });
    const authContext = userContext();

    await service.resolve({ authContext, flatObjectMetadataMaps });
    await service.resolve({ authContext, flatObjectMetadataMaps });

    expect(getOrRecompute).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('fails closed without throwing when the access lookup fails', async () => {
    const { service, find } = buildService({ roleName: 'member' });

    find.mockRejectedValueOnce(new Error('redis down'));

    await expect(
      service.resolve({ authContext: userContext(), flatObjectMetadataMaps }),
    ).resolves.toEqual({
      access: null,
      conversationObjectMetadataId: OBJECT_IDS.conversation,
      callObjectMetadataId: OBJECT_IDS.call,
    });
  });

  it('fails closed without throwing when the role lookup fails', async () => {
    const { service, getOrRecompute } = buildService({ roleName: 'admin' });

    getOrRecompute.mockRejectedValueOnce(new Error('cache down'));

    await expect(
      service.resolve({ authContext: userContext(), flatObjectMetadataMaps }),
    ).resolves.toMatchObject({ access: null });
  });

  it('does not filter in a workspace without the two objects', async () => {
    const { service, getOrRecompute } = buildService({ roleName: 'member' });

    await expect(
      service.resolve({
        authContext: userContext(),
        flatObjectMetadataMaps: createEmptyFlatEntityMaps(),
      }),
    ).resolves.toBeUndefined();
    expect(getOrRecompute).not.toHaveBeenCalled();
  });
});
