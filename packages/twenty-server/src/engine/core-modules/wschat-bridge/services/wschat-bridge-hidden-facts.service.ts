import { Injectable } from '@nestjs/common';

import { isDefined } from 'twenty-shared/utils';

import { ApplicationService } from 'src/engine/core-modules/application/application.service';
import { WSCHAT_BRIDGE_FIELDS } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import {
  WSCHAT_CALL_VISIBILITY_FIELDS,
  WSCHAT_CONVERSATION_VISIBILITY_FIELDS,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-fields.constant';
import { fromUpdateViewFieldInputToFlatViewFieldToUpdateOrThrow } from 'src/engine/metadata-modules/flat-view-field/utils/from-update-view-field-input-to-flat-view-field-to-update-or-throw.util';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { WorkspaceMigrationBuilderException } from 'src/engine/workspace-manager/workspace-migration/exceptions/workspace-migration-builder-exception';
import { WorkspaceMigrationValidateBuildAndRunService } from 'src/engine/workspace-manager/workspace-migration/services/workspace-migration-validate-build-and-run-service';

const FACT_NAMES = new Set<string>([
  ...Object.values(WSCHAT_CONVERSATION_VISIBILITY_FIELDS),
  ...Object.values(WSCHAT_CALL_VISIBILITY_FIELDS),
]);

// The visibility facts are internal ids: their columns, shown by upstream on the main tables and record pages of
// a new field, are hidden once, in one migration; a company that shows them again keeps them
@Injectable()
export class WschatBridgeHiddenFactsService {
  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly applicationService: ApplicationService,
    private readonly workspaceMigrationValidateBuildAndRunService: WorkspaceMigrationValidateBuildAndRunService,
  ) {}

  async apply(workspaceId: string): Promise<{ changed: string[] }> {
    const maps = await this.workspaceCacheService.getOrRecompute(workspaceId, [
      'flatFieldMetadataMaps',
      'flatViewFieldMaps',
      'flatViewFieldGroupMaps',
    ]);
    const factFieldIds = new Set(
      WSCHAT_BRIDGE_FIELDS.filter(({ name }) => FACT_NAMES.has(name))
        .map(
          ({ universalIdentifier }) =>
            maps.flatFieldMetadataMaps.byUniversalIdentifier[
              universalIdentifier
            ]?.id,
        )
        .filter(isDefined),
    );
    const factViewFields = Object.values(
      maps.flatViewFieldMaps.byUniversalIdentifier,
    ).filter(
      (viewField) =>
        isDefined(viewField) &&
        !isDefined(viewField.deletedAt) &&
        viewField.isVisible &&
        factFieldIds.has(viewField.fieldMetadataId),
    );

    if (factViewFields.length === 0) {
      return { changed: [] };
    }

    const { workspaceCustomFlatApplication } =
      await this.applicationService.findWorkspaceTwentyStandardAndCustomApplicationOrThrow(
        { workspaceId },
      );
    const applicationUniversalIdentifier =
      workspaceCustomFlatApplication.universalIdentifier;

    const result =
      await this.workspaceMigrationValidateBuildAndRunService.validateBuildAndRunWorkspaceMigration(
        {
          allFlatEntityOperationByMetadataName: {
            viewField: {
              flatEntityToCreate: [],
              flatEntityToDelete: [],
              flatEntityToUpdate: factViewFields
                .filter(isDefined)
                .map(({ id }) =>
                  fromUpdateViewFieldInputToFlatViewFieldToUpdateOrThrow({
                    updateViewFieldInput: { id, update: { isVisible: false } },
                    flatViewFieldMaps: maps.flatViewFieldMaps,
                    flatViewFieldGroupMaps: maps.flatViewFieldGroupMaps,
                    flatFieldMetadataMaps: maps.flatFieldMetadataMaps,
                    callerApplicationUniversalIdentifier:
                      applicationUniversalIdentifier,
                    workspaceCustomApplicationUniversalIdentifier:
                      applicationUniversalIdentifier,
                  }),
                ),
            },
          },
          workspaceId,
          isSystemBuild: false,
          applicationUniversalIdentifier,
        },
      );

    if (result.status === 'fail') {
      throw new WorkspaceMigrationBuilderException(
        result,
        'Hiding the visibility facts failed',
      );
    }

    return { changed: ['visibilityFacts'] };
  }
}
