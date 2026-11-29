// Facts WSChat writes on each record so the CRM can show an employee what WSChat shows him (README, "Record visibility")
export const WSCHAT_CONVERSATION_VISIBILITY_FIELDS = {
  ready: 'wschatReady',
  assigneeId: 'wschatAssigneeId',
  handoffId: 'wschatHandoffId',
  queueId: 'wschatQueueId',
  queueOpen: 'wschatQueueOpen',
  groupKey: 'wschatGroupKey',
  contactKey: 'wschatContactKey',
} as const;

export const WSCHAT_CALL_VISIBILITY_FIELDS = {
  viewerIds: 'wschatViewerIds',
  openToAll: 'wschatOpenToAll',
} as const;
