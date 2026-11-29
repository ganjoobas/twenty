import { IndexType } from 'twenty-shared/types';

import {
  WSCHAT_BRIDGE_CALL_OBJECT,
  WSCHAT_BRIDGE_CONVERSATION_OBJECT,
  WSCHAT_BRIDGE_FIELDS,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { WSCHAT_BRIDGE_VISIBILITY_INDEXES } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-indexes.constant';
import { WschatBridgeVisibilityIndexesService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-visibility-indexes.service';

jest.mock(
  'src/engine/metadata-modules/index-metadata/utils/generate-flat-index.util',
  () => ({
    generateFlatIndexMetadataWithNameOrThrow: ({
      flatIndex,
    }: {
      flatIndex: object;
    }) => ({ ...flatIndex, name: 'IDX_test' }),
  }),
);

const field = (name: string, isActive = true) => {
  const { universalIdentifier } = WSCHAT_BRIDGE_FIELDS.find(
    (definition) => definition.name === name,
  ) as { universalIdentifier: string };

  return [universalIdentifier, { id: name, universalIdentifier, isActive }];
};

const buildService = ({
  migrationStatus = 'success',
}: { migrationStatus?: 'success' | 'fail' } = {}) => {
  const validateBuildAndRunWorkspaceMigration = jest
    .fn()
    .mockResolvedValue({ status: migrationStatus });
  const service = new WschatBridgeVisibilityIndexesService(
    {
      getOrRecompute: jest.fn().mockResolvedValue({
        flatObjectMetadataMaps: {
          byUniversalIdentifier: {
            [WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier]: {
              nameSingular: 'wschatConversation',
              universalIdentifier:
                WSCHAT_BRIDGE_CONVERSATION_OBJECT.universalIdentifier,
            },
            [WSCHAT_BRIDGE_CALL_OBJECT.universalIdentifier]: {
              nameSingular: 'wschatCall',
              universalIdentifier:
                WSCHAT_BRIDGE_CALL_OBJECT.universalIdentifier,
            },
          },
        },
        flatFieldMetadataMaps: {
          byUniversalIdentifier: Object.fromEntries([
            field('wschatAssigneeId'),
            field('wschatHandoffId'),
            field('wschatQueueId', false),
            field('wschatViewerIds'),
          ]),
        },
        // The handoff index exists already; the group key field does not exist yet
        flatIndexMaps: {
          byUniversalIdentifier: {
            [WSCHAT_BRIDGE_VISIBILITY_INDEXES[1].universalIdentifier]: {},
          },
        },
      }),
    } as never,
    {
      findWorkspaceTwentyStandardAndCustomApplicationOrThrow: jest
        .fn()
        .mockResolvedValue({
          workspaceCustomFlatApplication: { universalIdentifier: 'custom-app' },
        }),
    } as never,
    { validateBuildAndRunWorkspaceMigration } as never,
  );

  return { service, validateBuildAndRunWorkspaceMigration };
};

describe('WschatBridgeVisibilityIndexesService', () => {
  it('creates only the missing indexes of existing active facts, built inside the call', async () => {
    const { service, validateBuildAndRunWorkspaceMigration } = buildService();

    await expect(service.ensure('workspace-id')).resolves.toEqual([
      'wschatConversation.wschatAssigneeId:index',
      'wschatCall.wschatViewerIds:index',
    ]);

    const [{ allFlatEntityOperationByMetadataName, shouldDeferActions }] =
      validateBuildAndRunWorkspaceMigration.mock.calls[0];

    expect(shouldDeferActions).toBe(false);
    expect(
      allFlatEntityOperationByMetadataName.index.flatEntityToCreate,
    ).toMatchObject([
      {
        universalIdentifier:
          WSCHAT_BRIDGE_VISIBILITY_INDEXES[0].universalIdentifier,
        indexType: IndexType.BTREE,
        isUnique: false,
        applicationUniversalIdentifier: 'custom-app',
      },
      {
        universalIdentifier:
          WSCHAT_BRIDGE_VISIBILITY_INDEXES[4].universalIdentifier,
        indexType: IndexType.GIN,
      },
    ]);
  });

  it('never fails the data model when the migration is refused', async () => {
    const { service } = buildService({ migrationStatus: 'fail' });

    await expect(service.ensure('workspace-id')).resolves.toEqual([]);
  });
});
