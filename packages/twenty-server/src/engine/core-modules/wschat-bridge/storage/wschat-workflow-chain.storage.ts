import { AsyncLocalStorage } from 'async_hooks';

import { type WschatWorkflowChain } from 'src/engine/core-modules/wschat-bridge/types/wschat-workflow-repeat.type';

const wschatWorkflowChainStorage = new AsyncLocalStorage<
  WschatWorkflowChain | undefined
>();

// Record events emitted inside fn know which workflow runs led to them (README, "Workflow repeats")
export const runInWschatWorkflowChain = <T>(
  chain: WschatWorkflowChain | undefined,
  fn: () => T,
): T => wschatWorkflowChainStorage.run(chain, fn);

export const getWschatWorkflowChain = (): WschatWorkflowChain | undefined =>
  wschatWorkflowChainStorage.getStore();
