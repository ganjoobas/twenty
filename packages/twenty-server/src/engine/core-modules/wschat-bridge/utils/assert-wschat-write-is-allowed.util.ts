import { type ObjectRecordsOperationType } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import {
  WSCHAT_CALL_VISIBILITY_FIELDS,
  WSCHAT_CONVERSATION_VISIBILITY_FIELDS,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-fields.constant';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { isWschatVisibilityObject } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
  PermissionsExceptionMessage,
} from 'src/engine/permissions/permissions.exception';

// Scalar fields, so each column carries the field's name
const FACT_COLUMN_NAMES = new Set<string>([
  ...Object.values(WSCHAT_CONVERSATION_VISIBILITY_FIELDS),
  ...Object.values(WSCHAT_CALL_VISIBILITY_FIELDS),
]);

// A filtered employee never creates a conversation or a call (they come from WSChat, and his would be an invisible
// orphan) and never writes a visibility fact, whatever the path: create, update, upsert, batch update or merge
export const assertWschatWriteIsAllowed = ({
  visibility,
  objectMetadataId,
  operationType,
  updatedColumns,
}: {
  visibility: WschatRecordVisibility | undefined;
  objectMetadataId: string;
  operationType: Exclude<ObjectRecordsOperationType, 'read'>;
  updatedColumns: string[];
}): void => {
  if (
    !isDefined(visibility) ||
    !isWschatVisibilityObject(visibility, objectMetadataId)
  ) {
    return;
  }

  if (operationType === 'create') {
    throw new PermissionsException(
      `${PermissionsExceptionMessage.PERMISSION_DENIED}: conversations and calls are created by WSChat only`,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }

  const factColumns = updatedColumns.filter((column) =>
    FACT_COLUMN_NAMES.has(column),
  );

  if (factColumns.length > 0) {
    throw new PermissionsException(
      `${PermissionsExceptionMessage.PERMISSION_DENIED}: ${factColumns.join(', ')} written by WSChat only`,
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  }
};
