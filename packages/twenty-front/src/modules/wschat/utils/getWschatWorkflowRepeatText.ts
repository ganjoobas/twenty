import { type WorkflowRunState } from '@/workflow/types/Workflow';
import { t } from '@lingui/core/macro';
import { isDefined } from 'twenty-shared/utils';

// "" for a run nobody's loop started
export const getWschatWorkflowRepeatText = (
  repeat: WorkflowRunState['wschatRepeat'],
): string => {
  if (!isDefined(repeat)) {
    return '';
  }

  const { number, limit, isStopped } = repeat;

  if (isStopped) {
    return t({
      message: `stopped, repeat limit reached: ${limit}`,
      context: 'wschat.workflow',
    });
  }

  return number > 0
    ? t({
        message: `repeat ${number} of ${limit}`,
        context: 'wschat.workflow',
      })
    : '';
};
