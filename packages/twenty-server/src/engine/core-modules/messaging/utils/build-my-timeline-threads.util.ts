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

// Threads in the order of `messageThreadIds`, summarised from the viewer's own messages only
export const buildMyTimelineThreads = ({
  messageThreadIds,
  messages,
  participants,
  ownHandles,
  channelByMessageChannelId,
}: {
  messageThreadIds: string[];
  messages: MyMessageRow[];
  participants: MyMessageParticipantRow[];
  ownHandles: Set<string>;
  channelByMessageChannelId: Map<string, TimelineThreadChannelDTO>;
}): MyTimelineThreadDTO[] => {
  const messagesByThreadId = new Map<string, MyMessageRow[]>();

  for (const message of messages) {
    const threadMessages = messagesByThreadId.get(message.messageThreadId);

    if (!isDefined(threadMessages)) {
      messagesByThreadId.set(message.messageThreadId, [message]);
    } else if (!threadMessages.some(({ id }) => id === message.id)) {
      threadMessages.push(message);
    }
  }

  return messageThreadIds.flatMap((messageThreadId) => {
    const threadMessages = [
      ...(messagesByThreadId.get(messageThreadId) ?? []),
    ].sort((a, b) => toTime(b.receivedAt) - toTime(a.receivedAt));
    const lastMessage = threadMessages[0];

    if (!isDefined(lastMessage)) {
      return [];
    }

    const firstMessage = threadMessages[threadMessages.length - 1];
    const counterparts = pickMyTimelineThreadCounterparts({
      participants: participants.filter(
        ({ messageId }) => messageId === lastMessage.id,
      ),
      direction: lastMessage.direction,
      ownHandles,
    });

    return [
      {
        id: messageThreadId,
        subject: firstMessage.subject ?? lastMessage.subject ?? '',
        lastMessageBody: toPreview(lastMessage.text),
        lastMessageReceivedAt: new Date(toTime(lastMessage.receivedAt)),
        lastMessageDirection: lastMessage.direction,
        lastMessageIsDraft: lastMessage.isDraft ?? false,
        numberOfMessagesInThread: threadMessages.length,
        counterpart: isDefined(counterparts[0])
          ? toParticipant(counterparts[0])
          : null,
        counterpartCount: counterparts.length,
        channel:
          channelByMessageChannelId.get(lastMessage.messageChannelId) ?? null,
      },
    ];
  });
};
