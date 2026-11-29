import { isDefined } from 'twenty-shared/utils';

import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { isWschatVisibilityObject } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/permissions/permissions.exception';

// Conversations and calls belong to WSChat: a filtered employee reads them and never writes them, on any path
// (create, update, upsert, batch update, merge, soft delete, restore, destroy); facts and sync keys included
export const assertWschatWriteIsAllowed = ({
  visibility,
  objectMetadataId,
}: {
  visibility: WschatRecordVisibility | undefined;
  objectMetadataId: string;
}): void => {
  if (
    isDefined(visibility) &&
    isWschatVisibilityObject(visibility, objectMetadataId)
  ) {
    throw new PermissionsException(
      `${PermissionsExceptionMessage.PERMISSION_DENIED}: conversations and calls are written by WSChat only`,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }
};
