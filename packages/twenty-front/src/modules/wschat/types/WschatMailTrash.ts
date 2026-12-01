export type WschatMailThreadChangeOutcome = 'DONE' | 'CRM_ONLY' | 'FAILED';

export type WschatMailThreadChangeReason =
  | 'MAILBOX_NOT_SUPPORTED'
  | 'MAILBOX_TRASH_NOT_FOUND'
  | 'MAILBOX_MOVE_FAILED'
  | 'MAILBOX_UNREACHABLE'
  | 'MESSAGE_GONE_FROM_MAILBOX'
  | 'MESSAGE_MOVED_IN_MAILBOX';

export type WschatMailThreadChange = {
  messageThreadId: string;
  outcome: WschatMailThreadChangeOutcome;
  reason: WschatMailThreadChangeReason | null;
};

export type WschatMyMailTrashQueryResult = {
  getMyMailTrash: {
    canDeleteInMailbox: boolean;
    retentionDays: number;
  };
};

export type WschatDeleteMyMailThreadsMutationResult = {
  deleteMyMailThreads: WschatMailThreadChange[];
};

export type WschatRestoreMyMailThreadsMutationResult = {
  restoreMyMailThreads: WschatMailThreadChange[];
};
