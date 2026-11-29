import { WSCHAT_BRIDGE_FIELDS } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { WschatBridgeHiddenFactsService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-hidden-facts.service';

jest.mock(
  'src/engine/metadata-modules/flat-view-field/utils/from-update-view-field-input-to-flat-view-field-to-update-or-throw.util',
  () => ({
    fromUpdateViewFieldInputToFlatViewFieldToUpdateOrThrow: ({
      updateViewFieldInput,
    }: {
      updateViewFieldInput: { id: string; update: { isVisible: boolean } };
    }) => updateViewFieldInput,
  }),
);

const fieldUniversalIdentifier = (name: string) =>
  WSCHAT_BRIDGE_FIELDS.find((field) => field.name === name)
    ?.universalIdentifier as string;

const viewField = (
  id: string,
  fieldMetadataId: string,
  overrides: object = {},
) => ({
  id,
  fieldMetadataId,
  isVisible: true,
  deletedAt: null,
  ...overrides,
});

const buildService = (viewFields: ReturnType<typeof viewField>[]) => {
  const validateBuildAndRunWorkspaceMigration = jest
    .fn()
    .mockResolvedValue({ status: 'success' });
  const service = new WschatBridgeHiddenFactsService(
    {
      getOrRecompute: jest.fn().mockResolvedValue({
        flatFieldMetadataMaps: {
          byUniversalIdentifier: {
            [fieldUniversalIdentifier('wschatAssigneeId')]: {
              id: 'assignee-field',
            },
            [fieldUniversalIdentifier('wschatViewerIds')]: {
              id: 'viewers-field',
            },
            [fieldUniversalIdentifier('outcome')]: { id: 'outcome-field' },
          },
        },
        flatViewFieldMaps: {
          byUniversalIdentifier: Object.fromEntries(
            viewFields.map((field) => [field.id, field]),
          ),
        },
        flatViewFieldGroupMaps: {},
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

describe('WschatBridgeHiddenFactsService', () => {
  it('hides every shown column of a fact in one migration, nothing else', async () => {
    const { service, validateBuildAndRunWorkspaceMigration } = buildService([
      viewField('index-assignee', 'assignee-field'),
      viewField('record-page-viewers', 'viewers-field'),
      viewField('hidden-already', 'assignee-field', { isVisible: false }),
      viewField('deleted', 'viewers-field', { deletedAt: '2026-11-01' }),
      viewField('index-outcome', 'outcome-field'),
    ]);

    await expect(service.apply('workspace-id')).resolves.toEqual({
      changed: ['visibilityFacts'],
    });
    expect(
      validateBuildAndRunWorkspaceMigration.mock.calls[0][0]
        .allFlatEntityOperationByMetadataName.viewField.flatEntityToUpdate,
    ).toEqual([
      { id: 'index-assignee', update: { isVisible: false } },
      { id: 'record-page-viewers', update: { isVisible: false } },
    ]);
  });

  it('runs no migration when no fact is shown', async () => {
    const { service, validateBuildAndRunWorkspaceMigration } = buildService([
      viewField('index-outcome', 'outcome-field'),
    ]);

    await expect(service.apply('workspace-id')).resolves.toEqual({
      changed: [],
    });
    expect(validateBuildAndRunWorkspaceMigration).not.toHaveBeenCalled();
  });
});
