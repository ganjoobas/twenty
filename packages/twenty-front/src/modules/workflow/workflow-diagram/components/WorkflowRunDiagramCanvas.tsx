import {
  type WorkflowRunState,
  type WorkflowRunStatus,
} from '@/workflow/types/Workflow';
import { WorkflowDiagramCanvasBase } from '@/workflow/workflow-diagram/components/WorkflowDiagramCanvasBase';

import { getWorkflowRunStatusTagProps } from '@/workflow/workflow-diagram/utils/getWorkflowRunStatusTagProps';
import { WorkflowDiagramDefaultEdgeReadonly } from '@/workflow/workflow-diagram/workflow-edges/components/WorkflowDiagramDefaultEdgeReadonly';
import { WorkflowRunDiagramStepNode } from '@/workflow/workflow-diagram/workflow-nodes/components/WorkflowRunDiagramStepNode';
import { getWschatWorkflowRepeatText } from '@/wschat/utils/getWschatWorkflowRepeatText';
import { ReactFlowProvider } from '@xyflow/react';

export const WorkflowRunDiagramCanvas = ({
  workflowRunStatus,
  wschatRepeat,
}: {
  workflowRunStatus: WorkflowRunStatus;
  wschatRepeat?: WorkflowRunState['wschatRepeat'];
}) => {
  const tagProps = getWorkflowRunStatusTagProps({
    workflowRunStatus,
  });

  return (
    <ReactFlowProvider>
      <WorkflowDiagramCanvasBase
        nodeTypes={{
          default: WorkflowRunDiagramStepNode,
        }}
        edgeTypes={{
          readonly: WorkflowDiagramDefaultEdgeReadonly,
        }}
        tagContainerTestId="workflow-run-status"
        tagColor={tagProps.color}
        tagText={[tagProps.text, getWschatWorkflowRepeatText(wschatRepeat)]
          .filter(Boolean)
          .join(' · ')}
      />
    </ReactFlowProvider>
  );
};
