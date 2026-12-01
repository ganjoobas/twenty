import { isDefined } from 'twenty-shared/utils';

import {
  type WschatMailThreadChange,
  type WschatMailThreadChangeReason,
} from '@/wschat/types/WschatMailTrash';

export type WschatMailChangesSummary =
  // None of the threads had anything in the viewer's own mailboxes
  | { kind: 'nothing' }
  | { kind: 'done' }
  | { kind: 'crmOnly'; reason: WschatMailThreadChangeReason }
  | { kind: 'failed'; reason: WschatMailThreadChangeReason | null };

// One toast for the whole request: a failure outweighs a partial change, which outweighs success
export const summarizeWschatMailChanges = (
  changes: WschatMailThreadChange[],
): WschatMailChangesSummary => {
  if (changes.length === 0) {
    return { kind: 'nothing' };
  }

  const failed = changes.find(({ outcome }) => outcome === 'FAILED');

  if (isDefined(failed)) {
    return { kind: 'failed', reason: failed.reason };
  }

  const crmOnlyReason = changes.find(
    ({ outcome, reason }) => outcome === 'CRM_ONLY' && isDefined(reason),
  )?.reason;

  return isDefined(crmOnlyReason)
    ? { kind: 'crmOnly', reason: crmOnlyReason }
    : { kind: 'done' };
};
