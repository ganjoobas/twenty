import { IndexType } from 'twenty-shared/types';

import {
  WSCHAT_BRIDGE_CALL_OBJECT,
  WSCHAT_BRIDGE_CONVERSATION_OBJECT,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import {
  WSCHAT_CALL_VISIBILITY_FIELDS,
  WSCHAT_CONVERSATION_VISIBILITY_FIELDS,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-fields.constant';

export type WschatBridgeVisibilityIndexDefinition = {
  universalIdentifier: string;
  objectUniversalIdentifier: string;
  fieldName: string;
  indexType: IndexType;
};

// The columns an employee's rule compares with his own ids; the GIN index serves "wschatViewerIds @> ARRAY[id]"
export const WSCHAT_BRIDGE_VISIBILITY_INDEXES: WschatBridgeVisibilityIndexDefinition[] =
  [
    {
      universalIdentifier: '2c71636d-c637-4c72-a462-edf97462a13c',
      objectUniversalIdentifier:
        WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier,
      fieldName: WSCHAT_CONVERSATION_VISIBILITY_FIELDS.assigneeId,
      indexType: IndexType.BTREE,
    },
    {
      universalIdentifier: '5c7cabda-60b9-4371-91d3-e0c85b3dcb97',
      objectUniversalIdentifier:
        WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier,
      fieldName: WSCHAT_CONVERSATION_VISIBILITY_FIELDS.handoffId,
      indexType: IndexType.BTREE,
    },
    {
      universalIdentifier: '98b7db94-b97c-4c09-9d50-1bbda17ef362',
      objectUniversalIdentifier:
        WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier,
      fieldName: WSCHAT_CONVERSATION_VISIBILITY_FIELDS.queueId,
      indexType: IndexType.BTREE,
    },
    {
      universalIdentifier: '410f1cc4-e7d7-4a3e-8017-358ee9b15686',
      objectUniversalIdentifier:
        WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier,
      fieldName: WSCHAT_CONVERSATION_VISIBILITY_FIELDS.groupKey,
      indexType: IndexType.BTREE,
    },
    {
      universalIdentifier: '0c66a110-d0d7-46e1-9de6-8daa6c267619',
      objectUniversalIdentifier: WSCHAT_BRIDGE_CALL_OBJECT.universalIdentifier,
      fieldName: WSCHAT_CALL_VISIBILITY_FIELDS.viewerIds,
      indexType: IndexType.GIN,
    },
  ];
