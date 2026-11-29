import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { wrapMemberAccessList } from 'src/engine/core-modules/wschat-bridge/controllers/wschat-bridge-member-access.controller';
import { WschatBridgeMemberAccessInput } from 'src/engine/core-modules/wschat-bridge/dtos/wschat-bridge-member-access.input';

const ACCESS = {
  membershipId: 'membership-1',
  conversationsAllowed: true,
  callsAllowed: true,
  seesAll: false,
  queueIds: ['queue-1'],
  groupKeys: ['queue-1:waha'],
  groupWhitelist: null,
};

// The same pipes, in the same order, as the PUT …/member-access body
const parseBody = async (body: unknown) =>
  new ValidationPipe({
    whitelist: true,
    expectedType: WschatBridgeMemberAccessInput,
  }).transform(wrapMemberAccessList.transform(body, { type: 'body' }), {
    type: 'body',
    metatype: WschatBridgeMemberAccessInput,
  });

describe('PUT /wschat-bridge/workspaces/:id/member-access body', () => {
  it.each([
    ['the list itself', [{ email: 'a@b.kg', access: ACCESS }]],
    [
      'the list under "members"',
      { members: [{ email: 'a@b.kg', access: ACCESS }] },
    ],
  ])('accepts %s', async (_, body) => {
    await expect(parseBody(body)).resolves.toMatchObject({
      members: [{ email: 'a@b.kg', access: ACCESS }],
    });
  });

  it('accepts an entry without callsAllowed (older WSChat)', async () => {
    const { callsAllowed: _callsAllowed, ...olderAccess } = ACCESS;

    await expect(
      parseBody([{ email: 'a@b.kg', access: olderAccess }]),
    ).resolves.toMatchObject({ members: [{ access: olderAccess }] });
  });

  it('accepts a whitelist of contact keys', async () => {
    await expect(
      parseBody([
        { email: 'a@b.kg', access: { ...ACCESS, groupWhitelist: ['c-1'] } },
      ]),
    ).resolves.toMatchObject({
      members: [{ access: { groupWhitelist: ['c-1'] } }],
    });
  });

  it.each([
    ['a missing whitelist key', { ...ACCESS, groupWhitelist: undefined }],
    ['an empty membership id', { ...ACCESS, membershipId: '' }],
    ['a non-boolean switch', { ...ACCESS, seesAll: 'yes' }],
    ['a non-boolean calls switch', { ...ACCESS, callsAllowed: 1 }],
    ['an empty queue id', { ...ACCESS, queueIds: [''] }],
    ['a non-string group key', { ...ACCESS, groupKeys: [1] }],
  ])('refuses %s', async (_, invalidAccess) => {
    await expect(
      parseBody([{ email: 'a@b.kg', access: invalidAccess }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an entry without access or with a bad e-mail', async () => {
    await expect(parseBody([{ email: 'a@b.kg' }])).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      parseBody([{ email: 'not-an-email', access: ACCESS }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
