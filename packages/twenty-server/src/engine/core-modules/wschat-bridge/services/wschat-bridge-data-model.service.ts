import { Injectable, Logger } from '@nestjs/common';

import { FieldMetadataType, RelationType } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import { type FlatApplication } from 'src/engine/core-modules/application/types/flat-application.type';
import { ApplicationService } from 'src/engine/core-modules/application/application.service';
import {
  WSCHAT_BRIDGE_FIELDS,
  WSCHAT_BRIDGE_OBJECTS,
  type WschatBridgeLocale,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import {
  planBridgeFields,
  planBridgeObjects,
  type WschatBridgeExistingField,
  type WschatBridgeExistingObject,
  type WschatBridgeFieldsPlan,
} from 'src/engine/core-modules/wschat-bridge/utils/plan-bridge-data-model.util';
import { retryWhileSchemaBusy } from 'src/engine/core-modules/wschat-bridge/utils/schema-busy-retry.util';
import { WschatBridgeVisibilityIndexesService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-visibility-indexes.service';
import { FieldMetadataService } from 'src/engine/metadata-modules/field-metadata/services/field-metadata.service';
import { ObjectMetadataService } from 'src/engine/metadata-modules/object-metadata/object-metadata.service';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';

export type WschatBridgeDataModelResult = {
  dataModelCreated: string[];
  dataModelRepaired: string[];
  dataModelConflicts: string[];
  // Nothing of the model is missing or blocked after this call
  dataModelReady: boolean;
};

type CurrentMetadata = {
  existingObjects: WschatBridgeExistingObject[];
  existingFields: WschatBridgeExistingField[];
};

// Objects and fields WSChat writes through the records API; only the bridge can add them (DATA_MODEL).
// Every write follows a fresh plan of what is missing, so a run that failed part-way is finished by the next one.
// shouldDeferActions: false (as upstream upgrade commands do) builds indexes inside the call instead of leaving
// deferred operations that make the next migration fail; updateManyObjects has no such switch, hence the retry
@Injectable()
export class WschatBridgeDataModelService {
  private readonly logger = new Logger(WschatBridgeDataModelService.name);

  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly objectMetadataService: ObjectMetadataService,
    private readonly fieldMetadataService: FieldMetadataService,
    private readonly applicationService: ApplicationService,
    private readonly visibilityIndexesService: WschatBridgeVisibilityIndexesService,
  ) {}

  // locale given: labels follow it; absent: labels are left alone and new items get English ones
  async ensure({
    workspaceId,
    locale,
  }: {
    workspaceId: string;
    locale?: WschatBridgeLocale;
  }): Promise<WschatBridgeDataModelResult> {
    const labelLocale = locale ?? 'en';
    const { workspaceCustomFlatApplication } =
      await this.applicationService.findWorkspaceTwentyStandardAndCustomApplicationOrThrow(
        { workspaceId },
      );

    const objectsPlan = planBridgeObjects({
      definitions: WSCHAT_BRIDGE_OBJECTS,
      existingObjects: (await this.loadCurrentMetadata(workspaceId))
        .existingObjects,
      locale,
    });

    // One workspace migration per object (createOneObject also adds its view and navigation item)
    for (const definition of objectsPlan.toCreate) {
      await retryWhileSchemaBusy(() =>
        this.objectMetadataService.createOneObject({
          createObjectInput: {
            universalIdentifier: definition.universalIdentifier,
            nameSingular: definition.nameSingular,
            namePlural: definition.namePlural,
            labelSingular: definition.labelSingular[labelLocale],
            labelPlural: definition.labelPlural[labelLocale],
            description: definition.description,
            icon: definition.icon,
            isLabelSyncedWithName: false,
          },
          workspaceId,
          ownerFlatApplication: workspaceCustomFlatApplication,
          shouldDeferActions: false,
        }),
      );
    }

    if (objectsPlan.toUpdate.length > 0) {
      await retryWhileSchemaBusy(() =>
        this.objectMetadataService.updateManyObjects({
          updateObjectInputs: objectsPlan.toUpdate.map(({ id, update }) => ({
            id,
            update,
          })),
          workspaceId,
        }),
      );
    }

    const createdFieldNames = await this.createMissingFields({
      workspaceId,
      locale,
      labelLocale,
      ownerFlatApplication: workspaceCustomFlatApplication,
    });

    // Planned again after creation: reverse lists only exist now and get their translated labels here
    const fieldsPlan = await this.planFields(workspaceId, locale);

    for (const { id, update } of fieldsPlan.toUpdate) {
      await retryWhileSchemaBusy(() =>
        this.fieldMetadataService.updateOneField({
          updateFieldInput: { id, ...update },
          workspaceId,
          shouldDeferActions: false,
        }),
      );
    }

    const createdIndexNames =
      await this.visibilityIndexesService.ensure(workspaceId);

    const result: WschatBridgeDataModelResult = {
      dataModelCreated: [
        ...objectsPlan.toCreate.map(({ nameSingular }) => nameSingular),
        ...createdFieldNames,
        ...createdIndexNames,
      ],
      dataModelRepaired: [
        ...objectsPlan.toUpdate.map(({ nameSingular }) => nameSingular),
        ...fieldsPlan.toUpdate.map(({ reportName }) => reportName),
      ],
      dataModelConflicts: [...objectsPlan.conflicts, ...fieldsPlan.conflicts],
      dataModelReady:
        objectsPlan.conflicts.length === 0 &&
        fieldsPlan.toCreate.length === 0 &&
        fieldsPlan.conflicts.length === 0,
    };

    if (result.dataModelConflicts.length > 0) {
      this.logger.warn(
        `Workspace ${workspaceId}: data model left untouched (not ours or another shape): ${result.dataModelConflicts.join(', ')}`,
      );
    }

    return result;
  }

  // All missing fields of every object in ONE workspace migration
  private async createMissingFields({
    workspaceId,
    locale,
    labelLocale,
    ownerFlatApplication,
  }: {
    workspaceId: string;
    locale?: WschatBridgeLocale;
    labelLocale: WschatBridgeLocale;
    ownerFlatApplication: FlatApplication;
  }): Promise<string[]> {
    const plan = await this.planFields(workspaceId, locale);

    if (plan.toCreate.length === 0) {
      return [];
    }

    await retryWhileSchemaBusy(() =>
      this.fieldMetadataService.createManyFields({
        createFieldInputs: plan.toCreate.map(
          ({
            definition,
            objectMetadataId,
            relationTargetObjectMetadataId,
          }) => ({
            objectMetadataId,
            universalIdentifier: definition.universalIdentifier,
            type: definition.type,
            name: definition.name,
            label: definition.label[labelLocale],
            icon: definition.icon,
            ...(isDefined(definition.description)
              ? { description: definition.description[labelLocale] }
              : {}),
            // A field with a default is NOT NULL, so existing rows are backfilled with it and never read null
            isNullable: !isDefined(definition.defaultValue),
            ...(isDefined(definition.defaultValue)
              ? { defaultValue: definition.defaultValue }
              : {}),
            ...(isDefined(definition.options)
              ? {
                  options: definition.options.map(
                    ({ value, label, color }, position) => ({
                      value,
                      label: label[labelLocale],
                      color,
                      position,
                    }),
                  ),
                }
              : {}),
            isUIEditable: definition.isUIEditable ?? false,
            isLabelSyncedWithName: false,
            ...(definition.type === FieldMetadataType.RELATION
              ? {}
              : { isUnique: definition.isUnique }),
            ...(isDefined(definition.relation) &&
            isDefined(relationTargetObjectMetadataId)
              ? {
                  relationCreationPayload: {
                    type: RelationType.MANY_TO_ONE,
                    targetObjectMetadataId: relationTargetObjectMetadataId,
                    // English so the reverse list's computed name is the same in every workspace
                    targetFieldLabel: definition.relation.reverseLabel.en,
                    targetFieldIcon: definition.relation.reverseIcon,
                  },
                }
              : {}),
          }),
        ),
        workspaceId,
        ownerFlatApplication,
        shouldDeferActions: false,
      }),
    );

    return plan.toCreate.map(({ reportName }) => reportName);
  }

  private async planFields(
    workspaceId: string,
    locale?: WschatBridgeLocale,
  ): Promise<WschatBridgeFieldsPlan> {
    const { existingObjects, existingFields } =
      await this.loadCurrentMetadata(workspaceId);

    const neededObjectUniversalIdentifiers = new Set(
      WSCHAT_BRIDGE_FIELDS.flatMap(
        ({ objectUniversalIdentifier, relation }) => [
          objectUniversalIdentifier,
          ...(isDefined(relation)
            ? [relation.targetObjectUniversalIdentifier]
            : []),
        ],
      ),
    );
    const neededObjects = existingObjects.filter(
      ({ universalIdentifier, isActive }) =>
        isActive && neededObjectUniversalIdentifiers.has(universalIdentifier),
    );

    return planBridgeFields({
      definitions: WSCHAT_BRIDGE_FIELDS,
      objectIdByUniversalIdentifier: Object.fromEntries(
        neededObjects.map(({ universalIdentifier, id }) => [
          universalIdentifier,
          id,
        ]),
      ),
      objectNameByUniversalIdentifier: Object.fromEntries(
        neededObjects.map(({ universalIdentifier, nameSingular }) => [
          universalIdentifier,
          nameSingular,
        ]),
      ),
      existingFields,
      locale,
    });
  }

  private async loadCurrentMetadata(
    workspaceId: string,
  ): Promise<CurrentMetadata> {
    const { flatObjectMetadataMaps, flatFieldMetadataMaps } =
      await this.workspaceCacheService.getOrRecompute(workspaceId, [
        'flatObjectMetadataMaps',
        'flatFieldMetadataMaps',
      ]);

    return {
      existingObjects: Object.values(
        flatObjectMetadataMaps.byUniversalIdentifier,
      )
        .filter(isDefined)
        .map((object) => ({
          id: object.id,
          universalIdentifier: object.universalIdentifier,
          nameSingular: object.nameSingular,
          labelSingular: object.labelSingular,
          labelPlural: object.labelPlural,
          isActive: object.isActive,
        })),
      existingFields: Object.values(flatFieldMetadataMaps.byUniversalIdentifier)
        .filter(isDefined)
        .map((field) => ({
          id: field.id,
          objectMetadataId: field.objectMetadataId,
          universalIdentifier: field.universalIdentifier,
          name: field.name,
          type: field.type,
          isUnique: field.isUnique,
          isActive: field.isActive,
          label: field.label,
        })),
    };
  }
}
