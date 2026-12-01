import { isNonEmptyString } from '@sniptt/guards';

import { type WschatMyTimelineThread } from '@/wschat/types/WschatMyTimelineThread';
import {
  MessageChannelVisibility,
  type TimelineThread,
} from '~/generated/graphql';

// The record tab's row shows the first participant; here that is the other party of the last message.
// The server returns only the viewer's own mail, which its owner always sees in full
export const toWschatTimelineThread = (
  thread: WschatMyTimelineThread,
  {
    toSelfTitle,
    noSubjectTitle,
  }: { toSelfTitle: string; noSubjectTitle: string },
): TimelineThread => ({
  id: thread.id,
  read: true,
  visibility: MessageChannelVisibility.SHARE_EVERYTHING,
  firstParticipant: thread.counterpart ?? {
    displayName: thread.isToSelf ? toSelfTitle : '',
    firstName: '',
    lastName: '',
    avatarUrl: '',
    handle: '',
  },
  lastTwoParticipants: [],
  participantCount: thread.counterpartCount,
  lastMessageReceivedAt: thread.lastMessageReceivedAt,
  lastMessageBody: thread.lastMessageBody,
  subject: isNonEmptyString(thread.subject.trim())
    ? thread.subject
    : noSubjectTitle,
  numberOfMessagesInThread: thread.numberOfMessagesInThread,
  lastMessageIsDraft: thread.lastMessageIsDraft,
  channel: thread.channel,
});
