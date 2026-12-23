import { workflowTriggerSchema } from '../workflow-trigger-schema';

const parseTriggerWithFilterValue = (value: string) =>
  workflowTriggerSchema.safeParse({
    name: 'New conversation',
    type: 'DATABASE_EVENT',
    settings: {
      eventName: 'wschatConversation.created',
      outputSchema: {},
      filter: {
        stepFilterGroups: [{ id: 'group', logicalOperator: 'AND' }],
        stepFilters: [
          {
            id: 'filter',
            type: 'SELECT',
            stepOutputKey: '{{trigger.properties.after.source}}',
            operand: 'IS',
            value,
            stepFilterGroupId: 'group',
          },
        ],
      },
    },
  });

describe('stepFilterSchema value', () => {
  it('refuses a list escaped twice', () => {
    const result = parseTriggerWithFilterValue('[\\"C_96\\",\\"C_101\\"]');

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('no backslashes');
  });

  it.each(['["C_96","C_101"]', '[]', 'false', '{{trigger.id}}', 'a \\"b\\"'])(
    'accepts %s',
    (value) => {
      expect(parseTriggerWithFilterValue(value).success).toBe(true);
    },
  );
});
