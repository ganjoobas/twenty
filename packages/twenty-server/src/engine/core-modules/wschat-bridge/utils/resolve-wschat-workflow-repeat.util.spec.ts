import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  getWschatWorkflowChain,
  runInWschatWorkflowChain,
} from 'src/engine/core-modules/wschat-bridge/storage/wschat-workflow-chain.storage';
import { type WschatWorkflowChain } from 'src/engine/core-modules/wschat-bridge/types/wschat-workflow-repeat.type';
import { resolveWschatWorkflowRepeat } from 'src/engine/core-modules/wschat-bridge/utils/resolve-wschat-workflow-repeat.util';
import {
  type WorkflowTrigger,
  WorkflowTriggerType,
} from 'src/modules/workflow/workflow-trigger/types/workflow-trigger.type';

const buildTrigger = (wschatRepeatLimit?: number): WorkflowTrigger => ({
  name: 'Record is updated',
  type: WorkflowTriggerType.DATABASE_EVENT,
  settings: {
    eventName: 'person.updated',
    outputSchema: {},
    wschatRepeatLimit,
  },
});

const countRuns = (workflowIds: string[], trigger: WorkflowTrigger) => {
  let chain: WschatWorkflowChain | undefined;
  let runs = 0;

  for (;;) {
    const repeat = resolveWschatWorkflowRepeat({
      chain,
      workflowId: workflowIds[runs % workflowIds.length],
      trigger,
    });

    if (repeat.isStopped) {
      return { runs, repeat };
    }

    chain = repeat.chain;
    runs += 1;
  }
};

describe('resolveWschatWorkflowRepeat', () => {
  it('does not count a run started by a person as a repeat', () => {
    expect(
      resolveWschatWorkflowRepeat({
        workflowId: 'a',
        trigger: buildTrigger(0),
      }),
    ).toEqual({ chain: { a: 1 }, number: 0, limit: 0, isStopped: false });
  });

  it('stops a workflow restarting itself after 10 repeats by default', () => {
    const { runs, repeat } = countRuns(['a'], buildTrigger());

    expect(runs).toBe(11);
    expect(repeat).toMatchObject({ number: 10, limit: 10, isStopped: true });
  });

  it.each([
    [0, 1],
    [3, 4],
    [25, 26],
  ])('honours the limit of the trigger: %i repeats', (limit, expectedRuns) => {
    expect(countRuns(['a'], buildTrigger(limit)).runs).toBe(expectedRuns);
  });

  it('stops two workflows restarting each other', () => {
    expect(countRuns(['a', 'b'], buildTrigger(3)).runs).toBe(8);
  });

  it('lets other workflows of the same chain run', () => {
    expect(
      resolveWschatWorkflowRepeat({
        chain: { a: 11 },
        workflowId: 'b',
        trigger: buildTrigger(),
      }),
    ).toMatchObject({ number: 0, isStopped: false });
  });
});

describe('wschat workflow chain storage', () => {
  it('reaches a listener of an event emitted after awaits, and only it', async () => {
    const eventEmitter = new EventEmitter2({ wildcard: true });
    const seen: (WschatWorkflowChain | undefined)[] = [];

    const listeners: Promise<void>[] = [];

    const listen = async () => {
      await Promise.resolve();
      seen.push(getWschatWorkflowChain());
    };

    eventEmitter.on('*.updated', () => listeners.push(listen()));

    const update = async () => {
      await Promise.resolve();
      eventEmitter.emit('person.updated');
    };

    await Promise.all([
      runInWschatWorkflowChain({ a: 1 }, update),
      runInWschatWorkflowChain({ b: 2 }, update),
      update(),
    ]);
    await Promise.all(listeners);

    expect(seen).toEqual([{ a: 1 }, { b: 2 }, undefined]);
  });
});
