import { isDefined } from 'twenty-shared/utils';

import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import {
  buildWschatCallVisibility,
  buildWschatConversationVisibility,
} from 'src/engine/core-modules/wschat-bridge/utils/build-wschat-visibility-rules.util';
import { findWschatVisibilityForeignKeys } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import {
  WSCHAT_VISIBILITY_FALSE,
  collectWschatVisibilityColumns,
  renderWschatVisibilitySql,
  type WschatVisibilityExpression,
} from 'src/engine/core-modules/wschat-bridge/utils/wschat-visibility-expression.util';
import { type WorkspaceTableShape } from 'src/engine/twenty-orm/table-shape/types/workspace-table-shape.type';
import { escapeIdentifier } from 'src/engine/workspace-manager/workspace-migration/utils/remove-sql-injection.util';

export type WschatRecordVisibilityCondition = {
  sql: string;
  parameters: Record<string, unknown>;
};

const TARGET_ALIAS = 'wschatVisibleTarget';
const QUOTED_TARGET_ALIAS = escapeIdentifier(TARGET_ALIAS);

// The rule of one of our two objects; undefined for any other object
export const resolveWschatVisibilityRule = (
  visibility: WschatRecordVisibility,
  objectMetadataId: string,
): WschatVisibilityExpression | undefined => {
  if (objectMetadataId === visibility.conversationObjectMetadataId) {
    return buildWschatConversationVisibility(visibility.access);
  }

  if (objectMetadataId === visibility.callObjectMetadataId) {
    return buildWschatCallVisibility(visibility.access);
  }

  return undefined;
};

// A table that lacks a fact column (data model not completed yet) shows nothing rather than failing the query
const resolveRuleForTable = (
  visibility: WschatRecordVisibility,
  tableShape: WorkspaceTableShape,
): WschatVisibilityExpression | undefined => {
  const rule = resolveWschatVisibilityRule(
    visibility,
    tableShape.objectMetadataId,
  );

  if (!isDefined(rule)) {
    return undefined;
  }

  return collectWschatVisibilityColumns(rule).every((column) =>
    isDefined(tableShape.columnShapeByColumnName[column]),
  )
    ? rule
    : WSCHAT_VISIBILITY_FALSE;
};

const isAlwaysVisible = (rule: WschatVisibilityExpression) =>
  rule.kind === 'constant' && rule.value;

// Our two objects get their rule; a row of any other object that points at them shows only while every
// conversation or call it points at is visible (README, "Record visibility")
export const buildWschatRecordVisibilityCondition = ({
  visibility,
  alias,
  tableShape,
  getTableShape,
}: {
  visibility: WschatRecordVisibility | undefined;
  alias: string;
  tableShape: WorkspaceTableShape;
  getTableShape: (objectMetadataId: string) => WorkspaceTableShape;
}): WschatRecordVisibilityCondition | undefined => {
  if (!isDefined(visibility)) {
    return undefined;
  }

  const ownRule = resolveRuleForTable(visibility, tableShape);

  if (isDefined(ownRule)) {
    return isAlwaysVisible(ownRule)
      ? undefined
      : renderWschatVisibilitySql(ownRule, alias);
  }

  const parameters: Record<string, unknown> = {};
  const parts = findWschatVisibilityForeignKeys(visibility, tableShape).flatMap(
    ({ joinColumnName, targetObjectMetadataId }) => {
      const targetTableShape = getTableShape(targetObjectMetadataId);
      const targetRule = resolveRuleForTable(visibility, targetTableShape);

      if (!isDefined(targetRule) || isAlwaysVisible(targetRule)) {
        return [];
      }

      const foreignKey = `${escapeIdentifier(alias)}.${escapeIdentifier(joinColumnName)}`;
      const target = renderWschatVisibilitySql(targetRule, TARGET_ALIAS);
      const targetTable = `${escapeIdentifier(targetTableShape.schemaName)}.${escapeIdentifier(targetTableShape.tableName)}`;

      Object.assign(parameters, target.parameters);

      return [
        `(${foreignKey} IS NULL OR EXISTS (SELECT 1 FROM ${targetTable} AS ${QUOTED_TARGET_ALIAS} WHERE ${QUOTED_TARGET_ALIAS}."id" = ${foreignKey} AND ${target.sql}))`,
      ];
    },
  );

  return parts.length === 0
    ? undefined
    : { sql: parts.join(' AND '), parameters };
};
