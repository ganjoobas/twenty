export const WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME = 'WschatMailTrashMirrorJob';

// One run reads this many new messages of the mailbox trash; the rest wait for the mailbox's next sync
export const WSCHAT_MAIL_TRASH_MIRROR_BATCH_SIZE = 500;

// Messages handled (and the cursor saved) together; also the size of a database IN list
export const WSCHAT_MAIL_TRASH_MIRROR_CHUNK_SIZE = 100;

export const WSCHAT_MAIL_TRASH_CURSOR_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type WschatMailTrashMirrorJobData = {
  workspaceId: string;
  messageChannelId: string;
};
