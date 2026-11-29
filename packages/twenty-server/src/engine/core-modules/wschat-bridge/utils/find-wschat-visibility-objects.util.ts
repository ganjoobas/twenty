import { isDefined } from 'twenty-shared/utils';

import {
  WSCHAT_BRIDGE_CALL_OBJECT,
  WSCHAT_BRIDGE_CONVERSATION_OBJECT,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { type WorkspaceTableShape } from 'src/engine/twenty-orm/table-shape/types/workspace-table-shape.type';

export type WschatVisibilityObjectIds = Pick<
  WschatRecordVisibility,
  'conversationObjectMetadataId' | 'callObjectMetadataId'
>;

export type WschatVisibilityForeignKey = {
  joinColumnName: string;
  targetObjectMetadataId: string;
};

// Found by universal identifier, so a same-name object that is not ours is never treated as ours
export const findWschatVisibilityObjectIds = (
  flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>,
): WschatVisibilityObjectIds => ({
  conversationObjectMetadataId:
    flatObjectMetadataMaps.byUniversalIdentifier[
      WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier
    ]?.id,
  callObjectMetadataId:
    flatObjectMetadataMaps.byUniversalIdentifier[
      WSCHAT_BRIDGE_CALL_OBJECT.universalIdentifier
    ]?.id,
});

export const isWschatVisibilityObject = (
  objectIds: WschatVisibilityObjectIds,
  objectMetadataId: string,
): boolean =>
  objectMetadataId === objectIds.conversationObjectMetadataId ||
  objectMetadataId === objectIds.callObjectMetadataId;

// Columns of another object that point at a conversation or a call (timeline activities, note and task targets,
// attachments, …); our two objects keep their own rule, so a call is not hidden by its conversation
export const findWschatVisibilityForeignKeys = (
  objectIds: WschatVisibilityObjectIds,
  tableShape: WorkspaceTableShape,
): WschatVisibilityForeignKey[] =>
  isWschatVisibilityObject(objectIds, tableShape.objectMetadataId)
    ? []
    : Object.values(tableShape.relationShapeByFieldName).flatMap(
        ({ joinColumnName, targetObjectMetadataId }) =>
          isDefined(joinColumnName) &&
          isWschatVisibilityObject(objectIds, targetObjectMetadataId)
            ? [{ joinColumnName, targetObjectMetadataId }]
            : [],
      );
