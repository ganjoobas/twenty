import { isString } from '@sniptt/guards';
import { isDefined } from 'twenty-shared/utils';

import { escapeIdentifier } from 'src/engine/workspace-manager/workspace-migration/utils/remove-sql-injection.util';

// Every member value is bound under a fixed name: one request serves one member, so a name never carries two values
export type WschatVisibilityParameterName =
  | 'wschatMembershipId'
  | 'wschatQueueIds'
  | 'wschatGroupKeys'
  | 'wschatGroupWhitelist';

// One rule, rendered to SQL for queries and evaluated in memory for realtime events, so both always agree.
// No negation anywhere: a NULL fact makes its comparison NULL in SQL and false here, and either way hides the record
export type WschatVisibilityExpression =
  | { kind: 'constant'; value: boolean }
  | { kind: 'and' | 'or'; operands: WschatVisibilityExpression[] }
  | { kind: 'isTrue' | 'isNull' | 'isNotNull'; column: string }
  | {
      // equals: the column is the value; listContains: the array column holds it
      kind: 'equals' | 'listContains';
      column: string;
      parameterName: WschatVisibilityParameterName;
      value: string;
    }
  | {
      kind: 'inList';
      column: string;
      parameterName: WschatVisibilityParameterName;
      value: string[];
    };

export const WSCHAT_VISIBILITY_TRUE: WschatVisibilityExpression = {
  kind: 'constant',
  value: true,
};

export const WSCHAT_VISIBILITY_FALSE: WschatVisibilityExpression = {
  kind: 'constant',
  value: false,
};

const isConstant = (expression: WschatVisibilityExpression, value: boolean) =>
  expression.kind === 'constant' && expression.value === value;

const combine = (
  kind: 'and' | 'or',
  operands: WschatVisibilityExpression[],
): WschatVisibilityExpression => {
  // false absorbs an AND, true absorbs an OR; the other constant is neutral
  const absorbing = kind === 'or';

  if (operands.some((operand) => isConstant(operand, absorbing))) {
    return absorbing ? WSCHAT_VISIBILITY_TRUE : WSCHAT_VISIBILITY_FALSE;
  }

  const remaining = operands.filter(
    (operand) => !isConstant(operand, !absorbing),
  );

  if (remaining.length === 0) {
    return absorbing ? WSCHAT_VISIBILITY_FALSE : WSCHAT_VISIBILITY_TRUE;
  }

  return remaining.length === 1 ? remaining[0] : { kind, operands: remaining };
};

export const wschatVisibilityAnd = (
  ...operands: WschatVisibilityExpression[]
): WschatVisibilityExpression => combine('and', operands);

export const wschatVisibilityOr = (
  ...operands: WschatVisibilityExpression[]
): WschatVisibilityExpression => combine('or', operands);

// An empty list matches nothing, so it never reaches SQL
export const wschatVisibilityInList = (
  column: string,
  parameterName: WschatVisibilityParameterName,
  value: string[],
): WschatVisibilityExpression =>
  value.length === 0
    ? WSCHAT_VISIBILITY_FALSE
    : { kind: 'inList', column, parameterName, value };

export const renderWschatVisibilitySql = (
  expression: WschatVisibilityExpression,
  alias: string,
): { sql: string; parameters: Record<string, unknown> } => {
  const parameters: Record<string, unknown> = {};
  const quote = (column: string) =>
    `${escapeIdentifier(alias)}.${escapeIdentifier(column)}`;

  const render = (node: WschatVisibilityExpression): string => {
    switch (node.kind) {
      case 'constant':
        return node.value ? 'TRUE' : 'FALSE';
      case 'and':
      case 'or':
        return `(${node.operands.map(render).join(` ${node.kind.toUpperCase()} `)})`;
      case 'isTrue':
        return `${quote(node.column)} IS TRUE`;
      case 'isNull':
        return `${quote(node.column)} IS NULL`;
      case 'isNotNull':
        return `${quote(node.column)} IS NOT NULL`;
      case 'equals':
        parameters[node.parameterName] = node.value;

        return `${quote(node.column)} = :${node.parameterName}`;
      case 'listContains':
        parameters[node.parameterName] = node.value;

        // Containment, not "= ANY(column)": only @> can use the GIN index of the array
        return `${quote(node.column)} @> ARRAY[CAST(:${node.parameterName} AS text)]`;
      case 'inList':
        parameters[node.parameterName] = node.value;

        return `${quote(node.column)} = ANY(CAST(:${node.parameterName} AS text[]))`;
    }
  };

  return { sql: render(expression), parameters };
};

export const evaluateWschatVisibility = (
  expression: WschatVisibilityExpression,
  record: Record<string, unknown>,
): boolean => {
  switch (expression.kind) {
    case 'constant':
      return expression.value;
    case 'and':
      return expression.operands.every((operand) =>
        evaluateWschatVisibility(operand, record),
      );
    case 'or':
      return expression.operands.some((operand) =>
        evaluateWschatVisibility(operand, record),
      );
    case 'isTrue':
      return record[expression.column] === true;
    case 'isNull':
      return !isDefined(record[expression.column]);
    case 'isNotNull':
      return isDefined(record[expression.column]);
    case 'equals':
      return record[expression.column] === expression.value;
    case 'listContains': {
      const values = record[expression.column];

      return Array.isArray(values) && values.includes(expression.value);
    }
    case 'inList': {
      const value = record[expression.column];

      return isString(value) && expression.value.includes(value);
    }
  }
};

// Columns the rule reads; a record of an object missing any of them is hidden
export const collectWschatVisibilityColumns = (
  expression: WschatVisibilityExpression,
): string[] => {
  switch (expression.kind) {
    case 'constant':
      return [];
    case 'and':
    case 'or':
      return expression.operands.flatMap(collectWschatVisibilityColumns);
    default:
      return [expression.column];
  }
};
