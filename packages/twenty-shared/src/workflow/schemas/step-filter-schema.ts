import { ViewFilterOperandDeprecated } from '@/types';
import { z } from 'zod';
import { ViewFilterOperand } from '../../types/ViewFilterOperand';

// WSChat: the AI chat sometimes escapes the list twice; such a filter never matches
const DOUBLE_ESCAPED_LIST_REGEX = /^\s*\[\s*\\+"/;

export const stepFilterSchema = z.object({
  id: z.string(),
  type: z.string(),
  stepOutputKey: z.string(),
  operand: z.enum(ViewFilterOperand).or(z.enum(ViewFilterOperandDeprecated)),
  value: z.string().refine((value) => !DOUBLE_ESCAPED_LIST_REGEX.test(value), {
    message:
      'The filter value is a list with escaped quotes. Send the list as plain JSON text, like ["A","B"], with no backslashes in the value itself.',
  }),
  stepFilterGroupId: z.string(),
  positionInStepFilterGroup: z.number().optional(),
  fieldMetadataId: z.string().optional(),
  compositeFieldSubFieldName: z.string().optional(),
  isFullRecord: z.boolean().optional(),
});
