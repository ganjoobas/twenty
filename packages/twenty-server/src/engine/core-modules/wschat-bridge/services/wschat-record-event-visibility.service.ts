import { Injectable, Logger } from '@nestjs/common';

import { isObject } from '@sniptt/guards';
import { type ObjectRecordEvent } from 'twenty-shared/database-events';
import { isDefined } from 'twenty-shared/utils';
import { In } from 'typeorm';

import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import { WschatRecordVisibilityService } from 'src/engine/core-modules/wschat-bridge/services/wschat-record-visibility.service';
import { resolveWschatVisibilityRule } from 'src/engine/core-modules/wschat-bridge/utils/build-wschat-record-visibility-condition.util';
import {
  findWschatVisibilityForeignKeys,
  findWschatVisibilityObjectIds,
  isWschatVisibilityObject,
  type WschatVisibilityForeignKey,
  type WschatVisibilityObjectIds,
} from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import {
  collectWschatVisibilityColumns,
  evaluateWschatVisibility,
} from 'src/engine/core-modules/wschat-bridge/utils/wschat-visibility-expression.util';
import { RelationType } from 'src/engine/metadata-modules/field-metadata/interfaces/relation-type.interface';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { type FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import { isMorphOrRelationFlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/utils/is-morph-or-relation-flat-field-metadata.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { buildWorkspaceTableShape } from 'src/engine/twenty-orm/table-shape/utils/build-workspace-table-shape.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';

// The record a subscriber would receive: the state after the change, or the last one for a deletion
const deliveredRecord = ({
  properties,
}: ObjectRecordEvent): Record<string, unknown> =>
  (('after' in properties ? properties.after : undefined) ??
    ('before' in properties ? properties.before : undefined) ??
    {}) as Record<string, unknown>;

const copyRecord = (record: unknown) =>
  isObject(record) ? { ...record } : record;

// Plain metadata read that cannot fail, for when the table shape could not be built
const pointsAtWschatObjects = ({
  objectMetadata,
  flatFieldMetadataMaps,
  objectIds,
}: {
  objectMetadata: FlatObjectMetadata;
  flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata>;
  objectIds: WschatVisibilityObjectIds;
}): boolean =>
  objectMetadata.fieldIds.some((fieldId) => {
    const field = findFlatEntityByIdInFlatEntityMaps({
      flatEntityId: fieldId,
      flatEntityMaps: flatFieldMetadataMaps,
    });

    return (
      isDefined(field) &&
      isMorphOrRelationFlatFieldMetadata(field) &&
      field.settings?.relationType === RelationType.MANY_TO_ONE &&
      isWschatVisibilityObject(objectIds, field.relationTargetObjectMetadataId)
    );
  });

// Upstream enriches the delivered records with relations in place; a copy per subscriber keeps one stream's
// relations out of another's payload
const copyEvent = <TEvent extends ObjectRecordEvent>(event: TEvent): TEvent =>
  ({
    ...event,
    properties: {
      ...event.properties,
      ...('before' in event.properties
        ? { before: copyRecord(event.properties.before) }
        : {}),
      ...('after' in event.properties
        ? { after: copyRecord(event.properties.after) }
        : {}),
    },
  }) as TEvent;

// Realtime record events for one subscriber, judged on the full records before upstream strips the fields his
// role cannot read: the same rule as the queries, a missing fact or link counting as hidden. Our objects are
// judged in memory; any other object pointing at them is checked against the database as the subscriber
@Injectable()
export class WschatRecordEventVisibilityService {
  private readonly logger = new Logger(WschatRecordEventVisibilityService.name);
  private readonly foreignKeysByObject = new WeakMap<
    FlatEntityMaps<FlatFieldMetadata>,
    WeakMap<FlatObjectMetadata, WschatVisibilityForeignKey[]>
  >();

  constructor(
    private readonly recordVisibilityService: WschatRecordVisibilityService,
    private readonly workspaceOrmManager: WorkspaceOrmManager,
  ) {}

  // Always copies, so the result is the subscriber's own
  async filterVisibleEvents<TEvent extends ObjectRecordEvent>(args: {
    workspaceId: string;
    objectMetadata: FlatObjectMetadata;
    flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>;
    flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata>;
    events: TEvent[];
    resolveSubscriberAuthContext: () => Promise<WorkspaceAuthContext>;
  }): Promise<TEvent[]> {
    return (await this.selectVisibleEvents(args)).map(copyEvent);
  }

  private async selectVisibleEvents<TEvent extends ObjectRecordEvent>({
    workspaceId,
    objectMetadata,
    flatObjectMetadataMaps,
    flatFieldMetadataMaps,
    events,
    resolveSubscriberAuthContext,
  }: {
    workspaceId: string;
    objectMetadata: FlatObjectMetadata;
    flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>;
    flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata>;
    events: TEvent[];
    resolveSubscriberAuthContext: () => Promise<WorkspaceAuthContext>;
  }): Promise<TEvent[]> {
    const objectIds = findWschatVisibilityObjectIds(flatObjectMetadataMaps);

    if (
      events.length === 0 ||
      (!isDefined(objectIds.conversationObjectMetadataId) &&
        !isDefined(objectIds.callObjectMetadataId))
    ) {
      return events;
    }

    const isOwnObject = isWschatVisibilityObject(objectIds, objectMetadata.id);
    const foreignKeys = isOwnObject
      ? []
      : this.findForeignKeys({
          workspaceId,
          objectMetadata,
          flatFieldMetadataMaps,
          objectIds,
        });

    if (!isDefined(foreignKeys)) {
      // Its links could not be read: an object pointing at ours is withheld, any other one goes out as usual
      return pointsAtWschatObjects({
        objectMetadata,
        flatFieldMetadataMaps,
        objectIds,
      })
        ? []
        : events;
    }

    if (!isOwnObject && foreignKeys.length === 0) {
      return events;
    }

    try {
      const authContext = await resolveSubscriberAuthContext();
      const visibility = await this.recordVisibilityService.resolve({
        authContext,
        flatObjectMetadataMaps,
      });

      if (!isDefined(visibility)) {
        return events;
      }

      const ownRule = resolveWschatVisibilityRule(
        visibility,
        objectMetadata.id,
      );

      if (isDefined(ownRule)) {
        const ruleColumns = collectWschatVisibilityColumns(ownRule);

        return events.filter((event) => {
          const record = deliveredRecord(event);

          return (
            ruleColumns.every((column) => column in record) &&
            evaluateWschatVisibility(ownRule, record)
          );
        });
      }

      const visibleTargetIds = await this.findVisibleTargetIds({
        authContext,
        flatObjectMetadataMaps,
        foreignKeys,
        events,
      });

      return events.filter((event) => {
        const record = deliveredRecord(event);

        return foreignKeys.every(({ joinColumnName }) => {
          const targetId = record[joinColumnName];

          return (
            joinColumnName in record &&
            (targetId === null || visibleTargetIds.has(String(targetId)))
          );
        });
      });
    } catch (error) {
      // Fail closed: a subscriber that cannot be resolved gets none of these events
      this.logger.warn(
        `Workspace ${workspaceId}: ${objectMetadata.nameSingular} events withheld from a stream (${error instanceof Error ? error.name : typeof error})`,
      );

      return [];
    }
  }

  // Once per object version, shared by every stream of every batch; undefined when its table shape cannot be built
  private findForeignKeys({
    workspaceId,
    objectMetadata,
    flatFieldMetadataMaps,
    objectIds,
  }: {
    workspaceId: string;
    objectMetadata: FlatObjectMetadata;
    flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata>;
    objectIds: WschatVisibilityObjectIds;
  }): WschatVisibilityForeignKey[] | undefined {
    const cache =
      this.foreignKeysByObject.get(flatFieldMetadataMaps) ??
      new WeakMap<FlatObjectMetadata, WschatVisibilityForeignKey[]>();
    const cached = cache.get(objectMetadata);

    if (isDefined(cached)) {
      return cached;
    }

    try {
      const foreignKeys = findWschatVisibilityForeignKeys(
        objectIds,
        buildWorkspaceTableShape({
          workspaceId,
          flatObjectMetadata: objectMetadata,
          flatFieldMetadataMaps,
        }),
      );

      cache.set(objectMetadata, foreignKeys);
      this.foreignKeysByObject.set(flatFieldMetadataMaps, cache);

      return foreignKeys;
    } catch (error) {
      this.logger.warn(
        `Workspace ${workspaceId}: links of ${objectMetadata.nameSingular} unreadable for realtime visibility (${error instanceof Error ? error.name : typeof error})`,
      );

      return undefined;
    }
  }

  private async findVisibleTargetIds({
    authContext,
    flatObjectMetadataMaps,
    foreignKeys,
    events,
  }: {
    authContext: WorkspaceAuthContext;
    flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>;
    foreignKeys: WschatVisibilityForeignKey[];
    events: ObjectRecordEvent[];
  }): Promise<Set<string>> {
    const targetIdsByObjectMetadataId = new Map<string, Set<string>>();

    for (const { joinColumnName, targetObjectMetadataId } of foreignKeys) {
      for (const event of events) {
        const targetId = deliveredRecord(event)[joinColumnName];

        if (isDefined(targetId)) {
          const targetIds =
            targetIdsByObjectMetadataId.get(targetObjectMetadataId) ??
            new Set<string>();

          targetIds.add(String(targetId));
          targetIdsByObjectMetadataId.set(targetObjectMetadataId, targetIds);
        }
      }
    }

    // Read through the subscriber's own repositories, which apply the visibility rule
    return this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      const visibleTargetIds = new Set<string>();

      for (const [objectMetadataId, targetIds] of targetIdsByObjectMetadataId) {
        const targetObjectMetadata = findFlatEntityByIdInFlatEntityMaps({
          flatEntityId: objectMetadataId,
          flatEntityMaps: flatObjectMetadataMaps,
        });

        if (!isDefined(targetObjectMetadata)) {
          continue;
        }

        const visibleTargets = await this.workspaceOrmManager
          .getRepository(targetObjectMetadata.nameSingular)
          .find({
            where: { id: In([...targetIds]) },
            withDeleted: true,
            select: ['id'],
          });

        for (const { id } of visibleTargets) {
          visibleTargetIds.add(String(id));
        }
      }

      return visibleTargetIds;
    }, authContext);
  }
}
