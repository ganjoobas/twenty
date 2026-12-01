import {
  type TimelineThreadChannel,
  type TimelineThreadParticipant,
} from '~/generated/graphql';

export type WschatMailBox = 'INBOX' | 'SENT' | 'ALL';

export type WschatMyTimelineThread = {
  id: string;
  subject: string;
  lastMessageBody: string;
  lastMessageReceivedAt: string;
  lastMessageDirection: 'INCOMING' | 'OUTGOING';
  lastMessageIsDraft: boolean;
  numberOfMessagesInThread: number;
  counterpart: TimelineThreadParticipant | null;
  counterpartCount: number;
  channel: TimelineThreadChannel | null;
};

export type WschatMyTimelineThreadsQueryResult = {
  getMyTimelineThreads: {
    totalNumberOfThreads: number;
    timelineThreads: WschatMyTimelineThread[];
  };
};

export type WschatMyTimelineThreadsQueryVariables = {
  page: number;
  pageSize: number;
  box: WschatMailBox;
  search: string | null;
};
