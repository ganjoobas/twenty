import { isDefined } from 'twenty-shared/utils';

import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { type MyMessageRow } from 'src/engine/core-modules/messaging/utils/build-my-timeline-threads.util';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/query-builder/workspace-select-query-builder';

export type MyTimelineThreadsLabelFilter =
  | { kind: 'category'; category: MyMailCategory }
  | { kind: 'folders'; messageFolderIds: string[] }
  | { kind: 'nothing' };

const CATEGORY_COLUMN = '"labelAssociation"."wschatMailCategories"';

const buildLabelCondition = (
  labelFilter: Exclude<MyTimelineThreadsLabelFilter, { kind: 'nothing' }>,
  schemaName: string,
): string => {
  if (labelFilter.kind === 'folders') {
    return `EXISTS (
      SELECT 1
      FROM "${schemaName}"."messageChannelMessageAssociationMessageFolder" "labelFolderLink"
      WHERE "labelFolderLink"."messageChannelMessageAssociationId" = "labelAssociation"."id"
        AND "labelFolderLink"."deletedAt" IS NULL
        AND "labelFolderLink"."messageFolderId" IN (:...labelFolderIds)
    )`;
  }

  const hasCategory = `${CATEGORY_COLUMN} @> ARRAY[CAST(:labelCategory AS text)]`;

  // Mail of other providers, not checked yet or in no tab would otherwise sit under no button at all
  return labelFilter.category === MyMailCategory.PRIMARY
    ? `(${CATEGORY_COLUMN} IS NULL OR cardinality(${CATEGORY_COLUMN}) = 0 OR ${hasCategory})`
    : hasCategory;
};

// One of the caller's own messages of the thread (of the box's direction) must carry the label
export const applyMyTimelineThreadsLabelCondition = (
  queryBuilder: WorkspaceSelectQueryBuilder,
  {
    schemaName,
    messageChannelIds,
    direction,
    labelFilter,
  }: {
    schemaName: string;
    messageChannelIds: string[];
    direction: MyMessageRow['direction'] | null;
    labelFilter: Exclude<MyTimelineThreadsLabelFilter, { kind: 'nothing' }>;
  },
): void => {
  queryBuilder.andWhere(
    `EXISTS (
      SELECT 1
      FROM "${schemaName}"."message" "labelMessage"
      INNER JOIN "${schemaName}"."messageChannelMessageAssociation" "labelAssociation"
        ON "labelAssociation"."messageId" = "labelMessage"."id"
        AND "labelAssociation"."deletedAt" IS NULL
      WHERE "labelMessage"."messageThreadId" = "messageThread"."id"
        AND "labelMessage"."deletedAt" IS NULL
        AND "labelAssociation"."messageChannelId" IN (:...labelChannelIds)
        ${isDefined(direction) ? 'AND "labelAssociation"."direction" = :labelDirection' : ''}
        AND ${buildLabelCondition(labelFilter, schemaName)}
    )`,
    {
      labelChannelIds: messageChannelIds,
      ...(isDefined(direction) ? { labelDirection: direction } : {}),
      ...(labelFilter.kind === 'folders'
        ? { labelFolderIds: labelFilter.messageFolderIds }
        : { labelCategory: labelFilter.category }),
    },
  );
};
