import { HttpException, Logger } from '@nestjs/common';

import { IsNull } from 'typeorm';

import { KeyValuePairType } from 'src/engine/core-modules/key-value-pair/key-value-pair.entity';
import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import { WschatBridgeMemberAccessService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-member-access.service';

const WORKSPACE_ID = '9a1b2c3d-0000-4000-8000-000000000001';

const access = (membershipId: string): WschatMemberAccess => ({
  membershipId,
  conversationsAllowed: true,
  callsAllowed: true,
  seesAll: false,
  queueIds: ['queue-secret-1'],
  groupKeys: ['queue-secret-1:waha'],
  groupWhitelist: null,
});

const buildService = ({
  previousUserIds = [],
}: { previousUserIds?: (string | null)[] } = {}) => {
  const keyValuePairs = {
    find: jest
      .fn()
      .mockResolvedValue(previousUserIds.map((userId) => ({ userId }))),
    delete: jest.fn().mockResolvedValue({ affected: previousUserIds.length }),
    insert: jest.fn().mockResolvedValue(undefined),
  };
  const transaction = jest.fn(async (work) =>
    work({ getRepository: () => keyValuePairs }),
  );
  const invalidate = jest.fn().mockResolvedValue(undefined);
  const findProvisionedOrThrow = jest
    .fn()
    .mockResolvedValue({ id: WORKSPACE_ID });
  const userWorkspaceFind = jest.fn().mockResolvedValue([
    { user: { id: 'user-anna', email: 'anna@acme.kg' } },
    { user: { id: 'user-bek', email: 'bek@acme.kg' } },
    // A soft-deleted user loads without its user row
    { user: null },
  ]);

  const service = new WschatBridgeMemberAccessService(
    { find: userWorkspaceFind } as never,
    { manager: { transaction } } as never,
    { findProvisionedOrThrow } as never,
    { invalidate } as never,
  );

  return {
    service,
    keyValuePairs,
    transaction,
    invalidate,
    findProvisionedOrThrow,
    userWorkspaceFind,
  };
};

describe('WschatBridgeMemberAccessService.replace', () => {
  afterEach(() => jest.restoreAllMocks());

  it('replaces the whole set of the workspace, matching e-mails in any case', async () => {
    const { service, keyValuePairs, invalidate, userWorkspaceFind } =
      buildService({ previousUserIds: ['user-anna', 'user-gone'] });

    const result = await service.replace(WORKSPACE_ID, [
      { email: ' Anna@ACME.kg ', access: access('m-anna') },
      { email: 'nobody@acme.kg', access: access('m-nobody') },
    ]);

    expect(result).toEqual({ stored: 1, removed: 1, unmatched: 1 });
    expect(userWorkspaceFind).toHaveBeenCalledWith({
      where: { workspaceId: WORKSPACE_ID },
      relations: { user: true },
    });

    const scope = {
      key: 'WSCHAT_MEMBER_ACCESS',
      type: KeyValuePairType.CONFIG_VARIABLE,
      applicationId: IsNull(),
      workspaceId: WORKSPACE_ID,
    };

    expect(keyValuePairs.delete).toHaveBeenCalledWith(scope);
    expect(keyValuePairs.insert).toHaveBeenCalledWith([
      {
        workspaceId: WORKSPACE_ID,
        userId: 'user-anna',
        applicationId: null,
        key: 'WSCHAT_MEMBER_ACCESS',
        type: KeyValuePairType.CONFIG_VARIABLE,
        value: access('m-anna'),
      },
    ]);
    // The stored and the removed employees: the first new, the second gone
    expect(invalidate).toHaveBeenCalledWith(WORKSPACE_ID, [
      'user-anna',
      'user-gone',
    ]);
    expect(keyValuePairs.delete.mock.invocationCallOrder[0]).toBeLessThan(
      keyValuePairs.insert.mock.invocationCallOrder[0],
    );
  });

  it('touches only rows of this workspace', async () => {
    const { service, keyValuePairs } = buildService();

    await service.replace(WORKSPACE_ID, []);

    for (const call of [
      ...keyValuePairs.find.mock.calls.map(([options]) => options.where),
      ...keyValuePairs.delete.mock.calls.map(([where]) => where),
    ]) {
      expect(call).toMatchObject({ workspaceId: WORKSPACE_ID });
    }
  });

  it('removes every row when the list is empty', async () => {
    const { service, keyValuePairs } = buildService({
      previousUserIds: ['user-anna', 'user-bek'],
    });

    await expect(service.replace(WORKSPACE_ID, [])).resolves.toEqual({
      stored: 0,
      removed: 2,
      unmatched: 0,
    });
    expect(keyValuePairs.insert).not.toHaveBeenCalled();
  });

  it('stores callsAllowed as false when an older payload leaves it out', async () => {
    const { service, keyValuePairs } = buildService();
    const { callsAllowed: _callsAllowed, ...olderAccess } = access('m-bek');

    await service.replace(WORKSPACE_ID, [
      { email: 'bek@acme.kg', access: olderAccess },
    ]);

    expect(keyValuePairs.insert.mock.calls[0][0][0].value).toEqual({
      ...access('m-bek'),
      callsAllowed: false,
    });
  });

  it('keeps only the contract keys of an access value', async () => {
    const { service, keyValuePairs } = buildService();

    await service.replace(WORKSPACE_ID, [
      {
        email: 'bek@acme.kg',
        access: { ...access('m-bek'), extra: 'dropped' } as WschatMemberAccess,
      },
    ]);

    expect(keyValuePairs.insert.mock.calls[0][0][0].value).toEqual(
      access('m-bek'),
    );
  });

  it('refuses a list naming the same person twice, before any write', async () => {
    const { service, transaction } = buildService();

    await expect(
      service.replace(WORKSPACE_ID, [
        { email: 'anna@acme.kg', access: access('a') },
        { email: 'ANNA@acme.kg', access: access('b') },
      ]),
    ).rejects.toBeInstanceOf(HttpException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('logs counts only, never e-mails or ids', async () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const { service } = buildService();

    await service.replace(WORKSPACE_ID, [
      { email: 'anna@acme.kg', access: access('m-secret-anna') },
    ]);

    const logged = JSON.stringify(logSpy.mock.calls);

    expect(logged).toContain('stored 1');
    expect(logged).not.toMatch(/anna|m-secret|queue-secret/);
  });
});
