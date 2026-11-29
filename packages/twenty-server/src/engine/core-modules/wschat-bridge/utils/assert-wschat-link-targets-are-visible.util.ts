import { isNonEmptyString } from '@sniptt/guards';
import { isDefined } from 'twenty-shared/utils';
import { In } from 'typeorm';

import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { findWschatVisibilityForeignKeys } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import {
  TwentyOrmException,
  TwentyOrmExceptionCode,
} from 'src/engine/twenty-orm/exceptions/twenty-orm.exception';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { type WorkspaceTableShape } from 'src/engine/twenty-orm/table-shape/types/workspace-table-shape.type';
import { POSTGRESQL_ERROR_CODES } from 'src/engine/workspace-query-executor/constants/postgres-error-codes.constants';
import { CONSTRAINT_VIOLATION_USER_FRIENDLY_MESSAGES } from 'src/engine/workspace-query-executor/constants/postgres-error-messages.constants';

// A row an employee writes (note or task target, attachment, …) may point only at a conversation or call he sees.
// A hidden one fails like an id that does not exist, the database's foreign-key refusal as the ORM reports it
export const assertWschatLinkTargetsAreVisible = async ({
  visibility,
  tableShape,
  rows,
  repository,
}: {
  visibility: WschatRecordVisibility | undefined;
  tableShape: WorkspaceTableShape;
  rows: Record<string, unknown>[];
  repository: Pick<WorkspaceRepository, 'getRepositoryForObjectMetadataId'>;
}): Promise<void> => {
  if (!isDefined(visibility)) {
    return;
  }

  for (const {
    joinColumnName,
    targetObjectMetadataId,
  } of findWschatVisibilityForeignKeys(visibility, tableShape)) {
    const targetIds = [
      ...new Set(
        rows.map((row) => row[joinColumnName]).filter(isNonEmptyString),
      ),
    ];

    if (targetIds.length === 0) {
      continue;
    }

    const visibleTargets = await repository
      .getRepositoryForObjectMetadataId(targetObjectMetadataId)
      .find({
        where: { id: In(targetIds) },
        withDeleted: true,
        select: ['id'],
      });

    if (visibleTargets.length < targetIds.length) {
      throw new TwentyOrmException(
        `insert or update on table "${tableShape.tableName}" violates foreign key constraint`,
        TwentyOrmExceptionCode.INVALID_INPUT,
        {
          userFriendlyMessage:
            CONSTRAINT_VIOLATION_USER_FRIENDLY_MESSAGES[
              POSTGRESQL_ERROR_CODES.FOREIGN_KEY_VIOLATION
            ],
        },
      );
    }
  }
};
