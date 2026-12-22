// Workflow id → how many times it has run in this chain of runs started by one another
export type WschatWorkflowChain = Record<string, number>;

export type WschatWorkflowRepeat = {
  chain: WschatWorkflowChain;
  number: number;
  limit: number;
  isStopped: boolean;
};
