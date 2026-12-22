import { getWschatWorkflowRepeatText } from '@/wschat/utils/getWschatWorkflowRepeatText';
import { capitalize, isDefined } from 'twenty-shared/utils';

// The server's words for a run past the repeat limit (workflow-trigger.job.ts)
const REPEAT_LIMIT_ERROR = /^Workflow stopped: .* limit of (\d+) repeats/;

export const getWschatWorkflowErrorText = <T extends string | null | undefined>(
  error: T,
): T | string => {
  const limit = error?.match(REPEAT_LIMIT_ERROR)?.[1];

  return isDefined(limit)
    ? capitalize(
        getWschatWorkflowRepeatText({
          number: Number(limit),
          limit: Number(limit),
          isStopped: true,
        }),
      )
    : error;
};
