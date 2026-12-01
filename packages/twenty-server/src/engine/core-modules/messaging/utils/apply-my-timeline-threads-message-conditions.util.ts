import { escapeForIlike, isDefined } from 'twenty-shared/utils';

import { type MyMessageRow } from 'src/engine/core-modules/messaging/utils/build-my-timeline-threads.util';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/query-builder/workspace-select-query-builder';

// live: the ordinary boxes; trashed: «Корзина», own links deleted from «Почта» while the message lives on
export type MyMailAssociationState = 'live' | 'trashed';

export const buildAssociationStateCondition = (
  alias: string,
  associationState: MyMailAssociationState,
): string =>
  `"${alias}"."deletedAt" ${associationState === 'live' ? 'IS NULL' : 'IS NOT NULL'}`;

export const applyOwnMessageCondition = (
  queryBuilder: WorkspaceSelectQueryBuilder,
  {
    schemaName,
    messageChannelIds,
    direction,
    associationState,
  }: {
    schemaName: string;
    messageChannelIds: string[];
    direction: MyMessageRow['direction'] | null;
    associationState: MyMailAssociationState;
  },
): void => {
  queryBuilder.andWhere(
    `EXISTS (
      SELECT 1
      FROM "${schemaName}"."message" "boxMessage"
      INNER JOIN "${schemaName}"."messageChannelMessageAssociation" "boxAssociation"
        ON "boxAssociation"."messageId" = "boxMessage"."id"
        AND ${buildAssociationStateCondition('boxAssociation', associationState)}
      WHERE "boxMessage"."messageThreadId" = "messageThread"."id"
        AND "boxMessage"."deletedAt" IS NULL
        AND "boxAssociation"."messageChannelId" IN (:...boxChannelIds)
        ${isDefined(direction) ? 'AND "boxAssociation"."direction" = :boxDirection' : ''}
    )`,
    {
      boxChannelIds: messageChannelIds,
      ...(isDefined(direction) ? { boxDirection: direction } : {}),
    },
  );
};

// Every word must match the subject or a participant of one of the caller's own messages of the thread
export const applySearchCondition = (
  queryBuilder: WorkspaceSelectQueryBuilder,
  {
    schemaName,
    messageChannelIds,
    searchWords,
    associationState,
  }: {
    schemaName: string;
    messageChannelIds: string[];
    searchWords: string[];
    associationState: MyMailAssociationState;
  },
): void => {
  searchWords.forEach((searchWord, index) => {
    const parameterName = `searchWord${index}`;

    queryBuilder.andWhere(
      `EXISTS (
        SELECT 1
        FROM "${schemaName}"."message" "searchMessage"
        INNER JOIN "${schemaName}"."messageChannelMessageAssociation" "searchAssociation"
          ON "searchAssociation"."messageId" = "searchMessage"."id"
          AND ${buildAssociationStateCondition('searchAssociation', associationState)}
        WHERE "searchMessage"."messageThreadId" = "messageThread"."id"
          AND "searchMessage"."deletedAt" IS NULL
          AND "searchAssociation"."messageChannelId" IN (:...searchChannelIds)
          AND (
            "searchMessage"."subject" ILIKE :${parameterName}
            OR EXISTS (
              SELECT 1
              FROM "${schemaName}"."messageParticipant" "searchParticipant"
              WHERE "searchParticipant"."messageId" = "searchMessage"."id"
                AND "searchParticipant"."deletedAt" IS NULL
                AND (
                  "searchParticipant"."handle" ILIKE :${parameterName}
                  OR "searchParticipant"."displayName" ILIKE :${parameterName}
                )
            )
          )
      )`,
      {
        searchChannelIds: messageChannelIds,
        [parameterName]: `%${escapeForIlike(searchWord)}%`,
      },
    );
  });
};
