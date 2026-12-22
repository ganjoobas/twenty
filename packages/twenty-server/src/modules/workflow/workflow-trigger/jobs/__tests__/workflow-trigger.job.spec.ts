import { WorkflowVersionStatus } from 'src/engine/core-modules/workflow/entities/workflow-version.entity';
import { WorkflowTriggerJob } from 'src/modules/workflow/workflow-trigger/jobs/workflow-trigger.job';
import { WorkflowTriggerType } from 'src/modules/workflow/workflow-trigger/types/workflow-trigger.type';

const buildJob = () => {
  const runner = { run: jest.fn(), createFailedRun: jest.fn() };
  const job = new WorkflowTriggerJob(
    runner as never,
    {
      findCoreWorkflowByIdOrWorkspaceWorkflowId: jest
        .fn()
        .mockResolvedValue({ id: 'core-workflow', name: 'Loop' }),
    } as never,
    {
      findCoreVersionById: jest.fn().mockResolvedValue({
        coreWorkflowId: 'core-workflow',
        status: WorkflowVersionStatus.ACTIVE,
        triggers: [
          {
            type: WorkflowTriggerType.DATABASE_EVENT,
            settings: { wschatRepeatLimit: 2 },
          },
        ],
      }),
    } as never,
    { captureExceptions: jest.fn() } as never,
  );

  return { job, runner };
};

const handleRepeat = (job: WorkflowTriggerJob, runsBefore: number) =>
  job.handle({
    workspaceId: 'workspace',
    workflowId: 'core-workflow',
    coreWorkflowVersionId: 'version',
    payload: {},
    wschatWorkflowChain: { 'core-workflow': runsBefore },
  });

describe('WorkflowTriggerJob repeat limit', () => {
  it('runs the last allowed repeat and hands the chain on', async () => {
    const { job, runner } = buildJob();

    await handleRepeat(job, 2);

    expect(runner.createFailedRun).not.toHaveBeenCalled();
    expect(runner.run).toHaveBeenCalledWith(
      expect.objectContaining({
        wschatRepeat: {
          chain: { 'core-workflow': 3 },
          number: 2,
          limit: 2,
          isStopped: false,
        },
      }),
    );
  });

  it('records a failed run instead of the repeat past the limit', async () => {
    const { job, runner } = buildJob();

    await handleRepeat(job, 3);

    expect(runner.run).not.toHaveBeenCalled();
    expect(runner.createFailedRun).toHaveBeenCalledTimes(1);
    expect(runner.createFailedRun).toHaveBeenCalledWith(
      expect.objectContaining({
        // The front words this text (getWschatWorkflowErrorText.ts)
        error:
          'Workflow stopped: it kept starting itself again and reached the limit of 2 repeats.',
        wschatRepeat: expect.objectContaining({ number: 2, isStopped: true }),
      }),
    );
  });
});
