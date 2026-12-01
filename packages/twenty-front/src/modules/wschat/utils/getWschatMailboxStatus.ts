import { type MessageChannel } from '@/accounts/types/MessageChannel';
import {
  MessageChannelSyncStage,
  MessageChannelSyncStatus,
  MessageChannelType,
} from 'twenty-shared/types';

export type WschatMailboxStatus =
  | { kind: 'noMailbox' }
  | { kind: 'pendingConfiguration'; connectedAccountId: string }
  | { kind: 'importing' }
  | { kind: 'ready' };

const MAIL_CHANNEL_TYPES = [
  MessageChannelType.EMAIL,
  MessageChannelType.EMAIL_GROUP,
];

const IMPORTING_STATUSES = [
  MessageChannelSyncStatus.NOT_SYNCED,
  MessageChannelSyncStatus.ONGOING,
];

// What an empty mail page should say, from the viewer's own message channels
export const getWschatMailboxStatus = (
  channels: Pick<
    MessageChannel,
    'type' | 'syncStage' | 'syncStatus' | 'connectedAccountId'
  >[],
): WschatMailboxStatus => {
  const mailChannels = channels.filter(({ type }) =>
    MAIL_CHANNEL_TYPES.includes(type),
  );

  if (mailChannels.length === 0) {
    return { kind: 'noMailbox' };
  }

  const configuredChannels = mailChannels.filter(
    ({ syncStage }) =>
      syncStage !== MessageChannelSyncStage.PENDING_CONFIGURATION,
  );

  if (configuredChannels.length === 0) {
    return {
      kind: 'pendingConfiguration',
      connectedAccountId: mailChannels[0].connectedAccountId,
    };
  }

  return configuredChannels.some(({ syncStatus }) =>
    IMPORTING_STATUSES.includes(syncStatus),
  )
    ? { kind: 'importing' }
    : { kind: 'ready' };
};
