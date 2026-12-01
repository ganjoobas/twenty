import {
  MessageChannelSyncStage,
  MessageChannelSyncStatus,
  MessageChannelType,
} from 'twenty-shared/types';

import { getWschatMailboxStatus } from '@/wschat/utils/getWschatMailboxStatus';

const channel = (
  overrides: Partial<Parameters<typeof getWschatMailboxStatus>[0][number]>,
) => ({
  type: MessageChannelType.EMAIL,
  syncStage: MessageChannelSyncStage.MESSAGE_LIST_FETCH_PENDING,
  syncStatus: MessageChannelSyncStatus.ACTIVE,
  connectedAccountId: 'account-1',
  ...overrides,
});

describe('getWschatMailboxStatus', () => {
  it('should ask to connect a mailbox when only chats or nothing are connected', () => {
    expect(getWschatMailboxStatus([])).toEqual({ kind: 'noMailbox' });
    expect(
      getWschatMailboxStatus([channel({ type: MessageChannelType.APP })]),
    ).toEqual({ kind: 'noMailbox' });
  });

  it('should send to the configuration step of a mailbox awaiting it', () => {
    expect(
      getWschatMailboxStatus([
        channel({
          syncStage: MessageChannelSyncStage.PENDING_CONFIGURATION,
          connectedAccountId: 'account-2',
        }),
      ]),
    ).toEqual({
      kind: 'pendingConfiguration',
      connectedAccountId: 'account-2',
    });
  });

  it.each([
    MessageChannelSyncStatus.NOT_SYNCED,
    MessageChannelSyncStatus.ONGOING,
  ])(
    'should say mail is loading while a configured mailbox is %s',
    (syncStatus) => {
      expect(
        getWschatMailboxStatus([
          channel({ syncStage: MessageChannelSyncStage.PENDING_CONFIGURATION }),
          channel({ syncStatus }),
        ]),
      ).toEqual({ kind: 'importing' });
    },
  );

  it('should be ready once a mailbox has synced', () => {
    expect(getWschatMailboxStatus([channel({})])).toEqual({ kind: 'ready' });
  });
});
