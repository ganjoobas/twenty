import { WschatMemberAccessReadService } from 'src/engine/core-modules/wschat-bridge/services/wschat-member-access-read.service';

const ACCESS = {
  membershipId: 'membership-1',
  conversationsAllowed: true,
  callsAllowed: true,
  seesAll: false,
  queueIds: [],
  groupKeys: [],
  groupWhitelist: null,
};

// Sent before calls had their own switch
const { callsAllowed: _callsAllowed, ...LEGACY_ACCESS } = ACCESS;

const buildService = (cached: unknown) => {
  const find = jest.fn().mockResolvedValue([
    { userId: 'user-1', value: ACCESS },
    { userId: 'user-2', value: { ...ACCESS, seesAll: 'yes' } },
    { userId: null, value: ACCESS },
    { userId: 'user-legacy', value: LEGACY_ACCESS },
  ]);
  const cache = {
    get: jest.fn().mockResolvedValue(cached),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };

  return {
    service: new WschatMemberAccessReadService(
      { find } as never,
      cache as never,
    ),
    find,
    cache,
  };
};

describe('WschatMemberAccessReadService', () => {
  it('answers from the shared cache when it holds the workspace', async () => {
    const { service, find } = buildService({ 'user-1': ACCESS });

    await expect(service.find('workspace-1', 'user-1')).resolves.toEqual(
      ACCESS,
    );
    await expect(service.find('workspace-1', 'user-9')).resolves.toBeNull();
    expect(find).not.toHaveBeenCalled();
  });

  it('loads the workspace once, keeping only well-formed rows, and caches it', async () => {
    const { service, find, cache } = buildService(undefined);
    const expected = {
      'user-1': ACCESS,
      'user-legacy': { ...ACCESS, callsAllowed: false },
    };

    await expect(service.findAll('workspace-1')).resolves.toEqual(expected);
    expect(find).toHaveBeenCalledWith({
      where: expect.objectContaining({
        workspaceId: 'workspace-1',
        key: 'WSCHAT_MEMBER_ACCESS',
      }),
    });
    expect(cache.set).toHaveBeenCalledWith(
      'wschat-bridge:member-access:workspace-1',
      expected,
      60_000,
    );
  });

  it('drops the cached workspace on invalidation', async () => {
    const { service, cache } = buildService(undefined);

    await service.invalidate('workspace-1');

    expect(cache.del).toHaveBeenCalledWith(
      'wschat-bridge:member-access:workspace-1',
    );
  });
});
