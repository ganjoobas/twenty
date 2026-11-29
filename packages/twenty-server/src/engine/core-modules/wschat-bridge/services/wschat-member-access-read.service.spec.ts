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

const buildService = ({
  cached,
  storedValue,
}: {
  cached?: unknown;
  storedValue?: unknown;
}) => {
  const findOne = jest
    .fn()
    .mockResolvedValue(
      storedValue === undefined
        ? null
        : { userId: 'user-1', value: storedValue },
    );
  const cache = {
    get: jest.fn().mockResolvedValue(cached),
    set: jest.fn().mockResolvedValue(undefined),
    mdel: jest.fn().mockResolvedValue(undefined),
  };

  return {
    service: new WschatMemberAccessReadService(
      { findOne } as never,
      cache as never,
    ),
    findOne,
    cache,
  };
};

describe('WschatMemberAccessReadService', () => {
  it('answers from the employee cache entry, an absent row included', async () => {
    const { service, findOne } = buildService({ cached: { access: null } });

    await expect(service.find('workspace-1', 'user-1')).resolves.toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('reads only this employee row on a miss and caches it', async () => {
    const { service, findOne, cache } = buildService({ storedValue: ACCESS });

    await expect(service.find('workspace-1', 'user-1')).resolves.toEqual(
      ACCESS,
    );
    expect(findOne).toHaveBeenCalledWith({
      where: expect.objectContaining({
        workspaceId: 'workspace-1',
        userId: 'user-1',
        key: 'WSCHAT_MEMBER_ACCESS',
      }),
    });
    expect(cache.set).toHaveBeenCalledWith(
      'wschat-bridge:member-access:workspace-1:user-1',
      { access: ACCESS },
      60_000,
    );
  });

  it('reads a row without callsAllowed (older WSChat) as calls not allowed', async () => {
    const { service } = buildService({ storedValue: LEGACY_ACCESS });

    await expect(service.find('workspace-1', 'user-1')).resolves.toEqual({
      ...ACCESS,
      callsAllowed: false,
    });
  });

  it('reads a malformed row as no row', async () => {
    const { service, cache } = buildService({
      storedValue: { ...ACCESS, seesAll: 'yes' },
    });

    await expect(service.find('workspace-1', 'user-1')).resolves.toBeNull();
    expect(cache.set).toHaveBeenCalledWith(
      'wschat-bridge:member-access:workspace-1:user-1',
      { access: null },
      60_000,
    );
  });

  it('drops the entries of the given employees', async () => {
    const { service, cache } = buildService({});

    await service.invalidate('workspace-1', ['user-1', 'user-2']);

    expect(cache.mdel).toHaveBeenCalledWith([
      'wschat-bridge:member-access:workspace-1:user-1',
      'wschat-bridge:member-access:workspace-1:user-2',
    ]);
  });
});
