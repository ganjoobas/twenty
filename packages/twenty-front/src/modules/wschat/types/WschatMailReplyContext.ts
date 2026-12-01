// The thread a reply is written in, and the key its draft is kept under (none for a server draft)
export type WschatMailReplyContext = {
  threadId: string;
  draftKey?: string;
};
