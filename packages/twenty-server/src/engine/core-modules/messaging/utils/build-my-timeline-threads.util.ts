import { isNonEmptyString } from '@sniptt/guards';
import { MessageParticipantRole } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import { type MyTimelineThreadDTO } from 'src/engine/core-modules/messaging/dtos/my-timeline-thread.dto';
import { type TimelineThreadChannelDTO } from 'src/engine/core-modules/messaging/dtos/timeline-thread-channel.dto';
import { type TimelineThreadParticipantDTO } from 'src/engine/core-modules/messaging/dtos/timeline-thread-participant.dto';

export const MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH = 280;

export type MyMessageRow = {
  id: string;
  messageThreadId: string;
  messageChannelId: string;
  subject: string | null;
  text: string | null;
  receivedAt: Date | string | null;
  isDraft: boolean | null;
  direction: 'INCOMING' | 'OUTGOING';
};

export type MyThreadStatsRow = {
  messageThreadId: string;
  messageCount: number | string;
  firstSubject: string | null;
};

export type MyMessageParticipantRow = {
  messageId: string;
  role: MessageParticipantRole;
  handle: string | null;
  displayName: string | null;
  personId: string | null;
  workspaceMemberId: string | null;
  personFirstName: string | null;
  personLastName: string | null;
  memberFirstName: string | null;
  memberLastName: string | null;
};

// Recipients in the order a person reads them on an outgoing message
const OUTGOING_COUNTERPART_ROLES = [
  MessageParticipantRole.TO,
  MessageParticipantRole.CC,
  MessageParticipantRole.BCC,
];

const toTime = (value: Date | string | null) =>
  isDefined(value) ? new Date(value).getTime() : 0;

const toPreview = (text: string | null) => {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();

  return flat.length > MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH
    ? `${flat.slice(0, MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH)}…`
    : flat;
};

const toParticipant = (
  participant: MyMessageParticipantRow,
): TimelineThreadParticipantDTO => {
  const firstName = participant.personFirstName || participant.memberFirstName;
  const lastName = participant.personLastName || participant.memberLastName;
  const fullName = [firstName, lastName].filter(Boolean).join(' ');

  return {
    personId: participant.personId,
    workspaceMemberId: participant.workspaceMemberId,
    firstName: firstName ?? '',
    lastName: lastName ?? '',
    displayName:
      fullName || participant.displayName || participant.handle || '',
    avatarUrl: '',
    handle: participant.handle ?? '',
  };
};

export const pickMyTimelineThreadCounterparts = ({
  participants,
  direction,
  ownHandles,
}: {
  participants: MyMessageParticipantRow[];
  direction: MyMessageRow['direction'];
  ownHandles: Set<string>;
}): MyMessageParticipantRow[] => {
  const seenHandles = new Set<string>();
  const others = participants.filter((participant) => {
    const handle = participant.handle?.trim().toLowerCase();

    if (!isDefined(handle) || handle === '' || ownHandles.has(handle)) {
      return false;
    }

    if (seenHandles.has(handle)) {
      return false;
    }
    seenHandles.add(handle);

    return true;
  });

  const preferredRoles =
    direction === 'INCOMING'
      ? [MessageParticipantRole.FROM]
      : OUTGOING_COUNTERPART_ROLES;

  return [
    ...preferredRoles.flatMap((role) =>
      others.filter((participant) => participant.role === role),
    ),
    ...others.filter(
      (participant) => !preferredRoles.includes(participant.role),
    ),
  ];
};

// Threads in the order of `messageThreadIds`, summarised from the viewer's own messages only:
// `stats` counts them per thread, `lastMessages` holds the newest one of each
export const buildMyTimelineThreads = ({
  messageThreadIds,
  stats,
  lastMessages,
  participants,
  ownHandles,
  channelByMessageChannelId,
}: {
  messageThreadIds: string[];
  stats: MyThreadStatsRow[];
  lastMessages: MyMessageRow[];
  participants: MyMessageParticipantRow[];
  ownHandles: Set<string>;
  channelByMessageChannelId: Map<string, TimelineThreadChannelDTO>;
}): MyTimelineThreadDTO[] => {
  const statsByThreadId = new Map(
    stats.map((row) => [row.messageThreadId, row]),
  );
  const lastMessageByThreadId = new Map(
    lastMessages.map((message) => [message.messageThreadId, message]),
  );

  return messageThreadIds.flatMap((messageThreadId) => {
    const lastMessage = lastMessageByThreadId.get(messageThreadId);

    if (!isDefined(lastMessage)) {
      return [];
    }

    const threadStats = statsByThreadId.get(messageThreadId);
    const lastMessageParticipants = participants.filter(
      ({ messageId }) => messageId === lastMessage.id,
    );
    const counterparts = pickMyTimelineThreadCounterparts({
      participants: lastMessageParticipants,
      direction: lastMessage.direction,
      ownHandles,
    });

    return [
      {
        id: messageThreadId,
        subject: threadStats?.firstSubject ?? lastMessage.subject ?? '',
        lastMessageBody: toPreview(lastMessage.text),
        lastMessageReceivedAt: new Date(toTime(lastMessage.receivedAt)),
        lastMessageDirection: lastMessage.direction,
        lastMessageIsDraft: lastMessage.isDraft ?? false,
        // COUNT comes back from Postgres as a string
        numberOfMessagesInThread: Number(threadStats?.messageCount ?? 1),
        counterpart: isDefined(counterparts[0])
          ? toParticipant(counterparts[0])
          : null,
        counterpartCount: counterparts.length,
        isToSelf:
          counterparts.length === 0 &&
          // A draft with no recipient yet is not to oneself
          lastMessageParticipants.some(
            ({ role, handle }) =>
              OUTGOING_COUNTERPART_ROLES.includes(role) &&
              isNonEmptyString(handle?.trim()),
          ),
        channel:
          channelByMessageChannelId.get(lastMessage.messageChannelId) ?? null,
      },
    ];
  });
};
