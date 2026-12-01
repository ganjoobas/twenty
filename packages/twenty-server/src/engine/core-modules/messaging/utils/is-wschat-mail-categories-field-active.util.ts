import { isDefined } from 'twenty-shared/utils';

import { WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { type WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';

// The column exists only after the bridge's enforce; asked of the metadata cache, never of the table
export const isWschatMailCategoriesFieldActive = async (
  workspaceCacheService: WorkspaceCacheService,
  workspaceId: string,
): Promise<boolean> => {
  const { flatFieldMetadataMaps } = await workspaceCacheService.getOrRecompute(
    workspaceId,
    ['flatFieldMetadataMaps'],
  );
  const field =
    flatFieldMetadataMaps.byUniversalIdentifier[
      WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER
    ];

  return isDefined(field) && field.isActive;
};
