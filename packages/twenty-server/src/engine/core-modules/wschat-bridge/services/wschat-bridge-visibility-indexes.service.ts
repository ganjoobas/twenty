import { Injectable, Logger } from '@nestjs/common';

import { isDefined } from 'twenty-shared/utils';

import { ApplicationService } from 'src/engine/core-modules/application/application.service';
import { WSCHAT_BRIDGE_FIELDS } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { WSCHAT_BRIDGE_VISIBILITY_INDEXES } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-visibility-indexes.constant';
import { retryWhileSchemaBusy } from 'src/engine/core-modules/wschat-bridge/utils/schema-busy-retry.util';
import { generateFlatIndexMetadataWithNameOrThrow } from 'src/engine/metadata-modules/index-metadata/utils/generate-flat-index.util';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { WorkspaceMigrationBuilderException } from 'src/engine/workspace-manager/workspace-migration/exceptions/workspace-migration-builder-exception';
import { WorkspaceMigrationValidateBuildAndRunService } from 'src/engine/workspace-manager/workspace-migration/services/workspace-migration-validate-build-and-run-service';

// Plain indexes on the visibility facts, as a company admin would add them in the data model settings (index metadata
// owned by the workspace application), built inside the call. Fixed universal identifiers: a deleted one comes back
@Injectable()
export class WschatBridgeVisibilityIndexesService {
  private readonly logger = new Logger(
    WschatBridgeVisibilityIndexesService.name,
  );

  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly applicationService: ApplicationService,
    private readonly workspaceMigrationValidateBuildAndRunService: WorkspaceMigrationValidateBuildAndRunService,
  ) {}

  // Never fails the caller: a missing index only costs speed, and the next enforce tries again
  async ensure(workspaceId: string): Promise<string[]> {
    try {
      return await this.createMissing(workspaceId);
    } catch (error) {
      this.logger.warn(
        `Workspace ${workspaceId}: visibility indexes not created (${error instanceof Error ? error.name : typeof error})`,
      );

      return [];
    }
  }

  private async createMissing(workspaceId: string): Promise<string[]> {
    const { flatObjectMetadataMaps, flatFieldMetadataMaps, flatIndexMaps } =
      await this.workspaceCacheService.getOrRecompute(workspaceId, [
        'flatObjectMetadataMaps',
        'flatFieldMetadataMaps',
        'flatIndexMaps',
      ]);
    const { workspaceCustomFlatApplication } =
      await this.applicationService.findWorkspaceTwentyStandardAndCustomApplicationOrThrow(
        { workspaceId },
      );
    const createdAt = new Date().toISOString();

    const toCreate = WSCHAT_BRIDGE_VISIBILITY_INDEXES.flatMap((definition) => {
      const flatObjectMetadata =
        flatObjectMetadataMaps.byUniversalIdentifier[
          definition.objectUniversalIdentifier
        ];
      const fieldUniversalIdentifier = WSCHAT_BRIDGE_FIELDS.find(
        ({ objectUniversalIdentifier, name }) =>
          objectUniversalIdentifier === definition.objectUniversalIdentifier &&
          name === definition.fieldName,
      )?.universalIdentifier;
      const flatFieldMetadata = isDefined(fieldUniversalIdentifier)
        ? flatFieldMetadataMaps.byUniversalIdentifier[fieldUniversalIdentifier]
        : undefined;

      if (
        !isDefined(flatObjectMetadata) ||
        !isDefined(flatFieldMetadata) ||
        !flatFieldMetadata.isActive ||
        isDefined(
          flatIndexMaps.byUniversalIdentifier[definition.universalIdentifier],
        )
      ) {
        return [];
      }

      return [
        {
          reportName: `${flatObjectMetadata.nameSingular}.${definition.fieldName}:index`,
          flatIndex: generateFlatIndexMetadataWithNameOrThrow({
            flatObjectMetadata,
            objectFlatFieldMetadatas: [flatFieldMetadata],
            flatIndex: {
              createdAt,
              updatedAt: createdAt,
              indexType: definition.indexType,
              indexWhereClause: null,
              isUnique: false,
              isSystemSideEffect: false,
              objectMetadataUniversalIdentifier:
                flatObjectMetadata.universalIdentifier,
              universalIdentifier: definition.universalIdentifier,
              applicationUniversalIdentifier:
                workspaceCustomFlatApplication.universalIdentifier,
              universalFlatIndexFieldMetadatas: [
                {
                  createdAt,
                  updatedAt: createdAt,
                  order: 0,
                  subFieldName: null,
                  fieldMetadataUniversalIdentifier:
                    flatFieldMetadata.universalIdentifier,
                  indexMetadataUniversalIdentifier:
                    definition.universalIdentifier,
                },
              ],
            },
          }),
        },
      ];
    });

    if (toCreate.length === 0) {
      return [];
    }

    await retryWhileSchemaBusy(async () => {
      const result =
        await this.workspaceMigrationValidateBuildAndRunService.validateBuildAndRunWorkspaceMigration(
          {
            allFlatEntityOperationByMetadataName: {
              index: {
                flatEntityToCreate: toCreate.map(({ flatIndex }) => flatIndex),
                flatEntityToDelete: [],
                flatEntityToUpdate: [],
              },
            },
            workspaceId,
            isSystemBuild: false,
            applicationUniversalIdentifier:
              workspaceCustomFlatApplication.universalIdentifier,
            shouldDeferActions: false,
          },
        );

      if (result.status === 'fail') {
        throw new WorkspaceMigrationBuilderException(
          result,
          'Validation errors occurred while creating visibility indexes',
        );
      }
    });

    return toCreate.map(({ reportName }) => reportName);
  }
}
