export const WSCHAT_MAIL_CATEGORIES_JOB_NAME = 'WschatMailCategoriesJob';

// One run looks at this many unchecked messages; the rest wait for the mailbox's next sync
export const WSCHAT_MAIL_CATEGORIES_BATCH_SIZE = 500;

// The records API refuses an update of more than QUERY_MAX_RECORDS (200) rows
export const WSCHAT_MAIL_CATEGORIES_WRITE_CHUNK_SIZE = 100;

export type WschatMailCategoriesJobData = {
  workspaceId: string;
  messageChannelId: string;
};
