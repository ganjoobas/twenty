import { WSCHAT_WORKFLOW_REPEAT_LIMIT_DEFAULT } from 'twenty-shared/workflow';

import {
  type WschatWorkflowChain,
  type WschatWorkflowRepeat,
} from 'src/engine/core-modules/wschat-bridge/types/wschat-workflow-repeat.type';
import {
  type WorkflowTrigger,
  WorkflowTriggerType,
} from 'src/modules/workflow/workflow-trigger/types/workflow-trigger.type';

export const resolveWschatWorkflowRepeat = ({
  chain = {},
  workflowId,
  trigger,
}: {
  chain?: WschatWorkflowChain;
  workflowId: string;
  trigger: WorkflowTrigger | undefined;
}): WschatWorkflowRepeat => {
  const number = chain[workflowId] ?? 0;
  const limit =
    (trigger?.type === WorkflowTriggerType.DATABASE_EVENT
      ? trigger.settings.wschatRepeatLimit
      : undefined) ?? WSCHAT_WORKFLOW_REPEAT_LIMIT_DEFAULT;
  const isStopped = number > limit;

  return {
    chain: { ...chain, [workflowId]: number + 1 },
    number: isStopped ? limit : number,
    limit,
    isStopped,
  };
};
