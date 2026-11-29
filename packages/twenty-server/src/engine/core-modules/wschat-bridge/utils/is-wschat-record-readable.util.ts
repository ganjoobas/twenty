import { isDefined } from 'twenty-shared/utils';

import { findWschatVisibilityObjectIds } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { type WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';

// For services that read a record by name and id with system rights (timelines of a record): a conversation or call
// the caller does not see reads as missing. Asked through the caller's own repository, in the request's context
export const isWschatRecordReadable = async ({
  workspaceOrmManager,
  flatObjectMetadataMaps,
  objectNameSingular,
  recordId,
}: {
  workspaceOrmManager: Pick<
    WorkspaceOrmManager,
    'executeInWorkspaceContext' | 'getRepository'
  >;
  flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>;
  objectNameSingular: string;
  recordId: string;
}): Promise<boolean> => {
  const objectIds = findWschatVisibilityObjectIds(flatObjectMetadataMaps);
  const isOurObject = [
    objectIds.conversationObjectMetadataId,
    objectIds.callObjectMetadataId,
  ].some(
    (objectMetadataId) =>
      isDefined(objectMetadataId) &&
      findFlatEntityByIdInFlatEntityMaps({
        flatEntityId: objectMetadataId,
        flatEntityMaps: flatObjectMetadataMaps,
      })?.nameSingular === objectNameSingular,
  );

  if (!isOurObject) {
    return true;
  }

  return workspaceOrmManager.executeInWorkspaceContext(async () => {
    const repository = workspaceOrmManager.getRepository(objectNameSingular);

    return (
      !isDefined(repository.internalContext.wschatRecordVisibility) ||
      repository.exists({ where: { id: recordId }, withDeleted: true })
    );
  });
};
