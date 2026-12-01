import { isDefined } from 'twenty-shared/utils';

import {
  WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER,
  WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER,
  WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { type WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';

// The column exists only after the bridge's enforce; asked of the metadata cache, never of the table
const isWschatFieldActive = async (
  workspaceCacheService: WorkspaceCacheService,
  workspaceId: string,
  universalIdentifier: string,
): Promise<boolean> => {
  const { flatFieldMetadataMaps } = await workspaceCacheService.getOrRecompute(
    workspaceId,
    ['flatFieldMetadataMaps'],
  );
  const field =
    flatFieldMetadataMaps.byUniversalIdentifier[universalIdentifier];

  return isDefined(field) && field.isActive;
};

export const isWschatMailCategoriesFieldActive = (
  workspaceCacheService: WorkspaceCacheService,
  workspaceId: string,
): Promise<boolean> =>
  isWschatFieldActive(
    workspaceCacheService,
    workspaceId,
    WSCHAT_MAIL_CATEGORIES_FIELD_UNIVERSAL_IDENTIFIER,
  );

// Both columns of the mailbox trash: deleting in the mailbox writes them together
export const isWschatMailTrashFieldsActive = async (
  workspaceCacheService: WorkspaceCacheService,
  workspaceId: string,
): Promise<boolean> =>
  (await isWschatFieldActive(
    workspaceCacheService,
    workspaceId,
    WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER,
  )) &&
  isWschatFieldActive(
    workspaceCacheService,
    workspaceId,
    WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER,
  );
