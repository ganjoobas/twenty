import { FeatureFlagKey, FieldMetadataType } from 'twenty-shared/types';
import { DataSource } from 'typeorm';

import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import {
  WSCHAT_BRIDGE_CALL_OBJECT,
  WSCHAT_BRIDGE_CONVERSATION_OBJECT,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import {
  WSCHAT_CALL_VISIBILITY_FIELDS,
  WSCHAT_CONVERSATION_VISIBILITY_FIELDS,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-fields.constant';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { RelationType } from 'src/engine/metadata-modules/field-metadata/interfaces/relation-type.interface';
import { createEmptyFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/constant/create-empty-flat-entity-maps.constant';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { getFlatFieldMetadataMock } from 'src/engine/metadata-modules/flat-field-metadata/__mocks__/get-flat-field-metadata.mock';
import { type FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import { getFlatObjectMetadataMock } from 'src/engine/metadata-modules/flat-object-metadata/__mocks__/get-flat-object-metadata.mock';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { NO_RECORD_READ_RESTRICTIONS } from 'src/engine/permissions/constants/no-record-read-restrictions.constant';
import { WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { buildWorkspaceTableShape } from 'src/engine/twenty-orm/table-shape/utils/build-workspace-table-shape.util';
import { type CompiledStatement } from 'src/engine/workspace-query-executor/utils/compile-named-parameters.util';

// A workspace with WSChat's two objects, a person and a timeline activity, for specs of the visibility hooks
export const TEST_WORKSPACE_ID = '20202020-1c0a-4b6e-9a1f-2f3e4d5c6b7a';

export const OBJECT_IDS = {
  conversation: 'conversation-object-id',
  call: 'call-object-id',
  person: 'person-object-id',
  timelineActivity: 'timeline-activity-object-id',
} as const;

const fieldId = (objectMetadataId: string, name: string) =>
  `${objectMetadataId}:${name}`;

const scalar = (
  objectMetadataId: string,
  name: string,
  type: FieldMetadataType,
): FlatFieldMetadata =>
  getFlatFieldMetadataMock({
    id: fieldId(objectMetadataId, name),
    universalIdentifier: fieldId(objectMetadataId, name),
    objectMetadataId,
    name,
    type,
  });

const relation = ({
  objectMetadataId,
  name,
  relationType,
  targetObjectMetadataId,
  targetFieldName,
}: {
  objectMetadataId: string;
  name: string;
  relationType: RelationType;
  targetObjectMetadataId: string;
  targetFieldName: string | null;
}): FlatFieldMetadata =>
  getFlatFieldMetadataMock({
    id: fieldId(objectMetadataId, name),
    universalIdentifier: fieldId(objectMetadataId, name),
    objectMetadataId,
    name,
    type: FieldMetadataType.RELATION,
    settings: { relationType },
    relationTargetObjectMetadataId: targetObjectMetadataId,
    relationTargetFieldMetadataId:
      targetFieldName === null
        ? null
        : fieldId(targetObjectMetadataId, targetFieldName),
  } as Parameters<typeof getFlatFieldMetadataMock>[0]);

const { UUID, TEXT, DATE_TIME, BOOLEAN, ARRAY } = FieldMetadataType;
const { MANY_TO_ONE, ONE_TO_MANY } = RelationType;
const BASE = (objectMetadataId: string) => [
  scalar(objectMetadataId, 'id', UUID),
  scalar(objectMetadataId, 'name', TEXT),
  scalar(objectMetadataId, 'deletedAt', DATE_TIME),
];

const FIELDS_BY_OBJECT_ID: Record<string, FlatFieldMetadata[]> = {
  [OBJECT_IDS.conversation]: [
    ...BASE(OBJECT_IDS.conversation),
    ...Object.values(WSCHAT_CONVERSATION_VISIBILITY_FIELDS).map((name) =>
      scalar(
        OBJECT_IDS.conversation,
        name,
        name === 'wschatReady' || name === 'wschatQueueOpen' ? BOOLEAN : TEXT,
      ),
    ),
    relation({
      objectMetadataId: OBJECT_IDS.conversation,
      name: 'person',
      relationType: MANY_TO_ONE,
      targetObjectMetadataId: OBJECT_IDS.person,
      targetFieldName: 'wsChatConversations',
    }),
  ],
  [OBJECT_IDS.call]: [
    ...BASE(OBJECT_IDS.call),
    scalar(OBJECT_IDS.call, WSCHAT_CALL_VISIBILITY_FIELDS.viewerIds, ARRAY),
    scalar(OBJECT_IDS.call, WSCHAT_CALL_VISIBILITY_FIELDS.openToAll, BOOLEAN),
    relation({
      objectMetadataId: OBJECT_IDS.call,
      name: 'conversation',
      relationType: MANY_TO_ONE,
      targetObjectMetadataId: OBJECT_IDS.conversation,
      targetFieldName: null,
    }),
  ],
  [OBJECT_IDS.person]: [
    ...BASE(OBJECT_IDS.person),
    relation({
      objectMetadataId: OBJECT_IDS.person,
      name: 'wsChatConversations',
      relationType: ONE_TO_MANY,
      targetObjectMetadataId: OBJECT_IDS.conversation,
      targetFieldName: 'person',
    }),
  ],
  [OBJECT_IDS.timelineActivity]: [
    ...BASE(OBJECT_IDS.timelineActivity),
    ...(
      [
        ['targetWschatConversation', OBJECT_IDS.conversation],
        ['targetWschatCall', OBJECT_IDS.call],
        ['targetPerson', OBJECT_IDS.person],
      ] as const
    ).map(([name, targetObjectMetadataId]) =>
      relation({
        objectMetadataId: OBJECT_IDS.timelineActivity,
        name,
        relationType: MANY_TO_ONE,
        targetObjectMetadataId,
        targetFieldName: null,
      }),
    ),
  ],
};

const OBJECTS: FlatObjectMetadata[] = (
  [
    [OBJECT_IDS.conversation, WSCHAT_BRIDGE_CONVERSATION_OBJECT],
    [OBJECT_IDS.call, WSCHAT_BRIDGE_CALL_OBJECT],
    [
      OBJECT_IDS.person,
      { universalIdentifier: 'person', nameSingular: 'person' },
    ],
    [
      OBJECT_IDS.timelineActivity,
      {
        universalIdentifier: 'timelineActivity',
        nameSingular: 'timelineActivity',
      },
    ],
  ] as [string, { universalIdentifier: string; nameSingular: string }][]
).map(([id, { universalIdentifier, nameSingular }]) =>
  getFlatObjectMetadataMock({
    id,
    universalIdentifier,
    nameSingular,
    namePlural: `${nameSingular}s`,
    isCustom: true,
    fieldIds: FIELDS_BY_OBJECT_ID[id].map((field) => field.id),
    labelIdentifierFieldMetadataId: fieldId(id, 'name'),
    imageIdentifierFieldMetadataId: null,
  }),
);

export const flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata> = {
  byUniversalIdentifier: Object.fromEntries(
    OBJECTS.map((object) => [object.universalIdentifier, object]),
  ),
  universalIdentifierById: Object.fromEntries(
    OBJECTS.map((object) => [object.id, object.universalIdentifier]),
  ),
  universalIdentifiersByApplicationId: {},
};

const ALL_FIELDS = Object.values(FIELDS_BY_OBJECT_ID).flat();

export const flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata> = {
  byUniversalIdentifier: Object.fromEntries(
    ALL_FIELDS.map((field) => [field.universalIdentifier, field]),
  ),
  universalIdentifierById: Object.fromEntries(
    ALL_FIELDS.map((field) => [field.id, field.universalIdentifier]),
  ),
  universalIdentifiersByApplicationId: {},
};

export const findTestObject = (objectMetadataId: string): FlatObjectMetadata =>
  OBJECTS.find(({ id }) => id === objectMetadataId) as FlatObjectMetadata;

export const getTestTableShape = (objectMetadataId: string) =>
  buildWorkspaceTableShape({
    workspaceId: TEST_WORKSPACE_ID,
    flatObjectMetadata: findTestObject(objectMetadataId),
    flatFieldMetadataMaps,
  });

export const MEMBER_ACCESS: WschatMemberAccess = {
  membershipId: 'membership-1',
  conversationsAllowed: true,
  callsAllowed: true,
  seesAll: false,
  queueIds: ['queue-1'],
  groupKeys: ['queue-1:waha'],
  groupWhitelist: null,
};

export const buildTestVisibility = (
  access: WschatMemberAccess | null = MEMBER_ACCESS,
): WschatRecordVisibility => ({
  access,
  conversationObjectMetadataId: OBJECT_IDS.conversation,
  callObjectMetadataId: OBJECT_IDS.call,
});

const DISABLED_FEATURE_FLAGS_MAP = Object.fromEntries(
  Object.values(FeatureFlagKey).map((featureFlagKey) => [
    featureFlagKey,
    false,
  ]),
) as Record<FeatureFlagKey, boolean>;

// Repositories as WorkspaceDataSource builds them, over an executor that records every statement
export const buildTestRepositories = ({
  visibility,
  shouldBypassPermissionChecks = false,
  rowsByStatementPrefix = {},
}: {
  visibility: WschatRecordVisibility | undefined;
  shouldBypassPermissionChecks?: boolean;
  rowsByStatementPrefix?: Record<string, Record<string, unknown>[]>;
}) => {
  const statements: CompiledStatement[] = [];
  const executor = {
    execute: async (statement: CompiledStatement) => {
      statements.push(statement);

      return (
        Object.entries(rowsByStatementPrefix).find(([prefix]) =>
          statement.text.startsWith(prefix),
        )?.[1] ?? []
      );
    },
  };
  const internalContext = {
    workspaceId: TEST_WORKSPACE_ID,
    featureFlagsMap: DISABLED_FEATURE_FLAGS_MAP,
    billingEntitlements: {},
    flatObjectMetadataMaps,
    flatFieldMetadataMaps,
    flatIndexMaps: createEmptyFlatEntityMaps(),
    permissionsPrincipals: undefined,
    recordPermissions: {
      isReadDisabled: jest.fn().mockResolvedValue(false),
      assertCanRunOperationOrThrow: jest.fn(),
      buildReadRecordsAccessSQLCondition: jest.fn().mockResolvedValue(true),
      buildWriteRecordsAccessSQLCondition: jest.fn().mockResolvedValue(true),
      assertCreatedRecordsMatchRowLevelPermissionsOrThrow: jest.fn(),
      assertUpdatesKeepRecordAccessOrThrow: jest.fn(),
    },
    recordFieldPermissions: {
      buildUnreadableFieldsSQLConditions: jest.fn().mockResolvedValue([]),
    },
    recordAccessGroupWrite: {
      isWriteTransactionRequired: jest.fn().mockResolvedValue(false),
      isRecordsBeforeWriteRequired: jest.fn().mockResolvedValue(false),
      findRelatedRecordsBeforeDelete: jest.fn().mockResolvedValue([]),
      recomputeAfterWrite: jest.fn().mockResolvedValue([]),
    },
    recordAccessGroupQueue: { queueRecompute: jest.fn() },
    recordStock: {
      assertRecordStockAvailable: jest.fn(),
      acquireRecordStock: jest.fn(),
      releaseRecordStock: jest.fn(),
    },
    objectIdByNameSingular: Object.fromEntries(
      OBJECTS.map(({ id, nameSingular }) => [nameSingular, id]),
    ),
    eventEmitterService: { emitDatabaseBatchEvent: jest.fn() },
    coreDataSource: new DataSource({ type: 'postgres' }),
    recordReadRestrictions: NO_RECORD_READ_RESTRICTIONS,
    wschatRecordVisibility: visibility,
  };

  const buildRepository = (objectMetadataId: string): WorkspaceRepository =>
    new WorkspaceRepository({
      tableShape: getTestTableShape(objectMetadataId),
      flatObjectMetadata: findTestObject(objectMetadataId),
      internalContext,
      authContext: {
        type: 'user',
        workspace: { id: TEST_WORKSPACE_ID },
      } as WorkspaceAuthContext,
      executor,
      // Opaque to the repository here: every permission service above is a stub
      permissionsPrincipals: shouldBypassPermissionChecks
        ? undefined
        : ({} as never),
      shouldBypassPermissionChecks,
      shouldSkipEventEmission: true,
      tableShapeByObjectMetadataId: getTestTableShape,
      flatObjectMetadataByObjectMetadataId: findTestObject,
      getRepositoryForObjectMetadataId: buildRepository as never,
      isTransactional: true,
      runInNewTransaction: jest.fn(),
    });

  return {
    statements,
    repositoryFor: (objectName: keyof typeof OBJECT_IDS) =>
      buildRepository(OBJECT_IDS[objectName]),
  };
};
