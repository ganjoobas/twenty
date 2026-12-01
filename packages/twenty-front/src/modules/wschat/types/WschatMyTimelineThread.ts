import {
  type TimelineThreadChannel,
  type TimelineThreadParticipant,
} from '~/generated/graphql';

export type WschatMailBox = 'INBOX' | 'SENT' | 'ALL' | 'TRASH';

export type WschatMailCategory =
  | 'PRIMARY'
  | 'PROMOTIONS'
  | 'SOCIAL'
  | 'UPDATES'
  | 'FORUMS';

// A Gmail category, or a folder of the viewer's other mailboxes by its name
export type WschatMailLabel =
  | { category: WschatMailCategory; folderName?: never }
  | { folderName: string; category?: never };

export type WschatMyMailLabelsQueryResult = {
  getMyMailLabels: {
    categories: WschatMailCategory[];
    folderNames: string[];
  };
};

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
  isToSelf: boolean;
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
  category: WschatMailCategory | null;
  folderName: string | null;
};
