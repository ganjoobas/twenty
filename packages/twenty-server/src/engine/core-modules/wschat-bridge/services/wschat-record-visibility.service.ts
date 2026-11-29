import { Injectable, Logger } from '@nestjs/common';

import { isDefined } from 'twenty-shared/utils';

import {
  type PendingActivationUserWorkspaceAuthContext,
  type UserWorkspaceAuthContext,
  type WorkspaceAuthContext,
} from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
import { type WschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import { WschatMemberAccessReadService } from 'src/engine/core-modules/wschat-bridge/services/wschat-member-access-read.service';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import {
  isWschatFullAccessRole,
  isWschatVisibilityFilteredAuthContext,
} from 'src/engine/core-modules/wschat-bridge/utils/classify-wschat-visibility-principal.util';
import { findWschatVisibilityObjectIds } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';

const FULL_ACCESS = Symbol('full access');

// Who the WSChat visibility rule applies to (README, "Record visibility"). Decided once per auth context, which
// is one per request: every workspace context of the request reuses the answer
@Injectable()
export class WschatRecordVisibilityService {
  private readonly logger = new Logger(WschatRecordVisibilityService.name);
  private readonly visibilityByAuthContext = new WeakMap<
    WorkspaceAuthContext,
    Promise<WschatRecordVisibility | undefined>
  >();

  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly memberAccessReadService: WschatMemberAccessReadService,
  ) {}

  // undefined: not filtered (not an employee, a full-access role, or a workspace without our objects).
  // Never throws: a failed lookup hides the two objects and leaves every other object alone
  async resolve({
    authContext,
    flatObjectMetadataMaps,
  }: {
    authContext: WorkspaceAuthContext;
    flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>;
  }): Promise<WschatRecordVisibility | undefined> {
    if (!isWschatVisibilityFilteredAuthContext(authContext)) {
      return undefined;
    }

    const objectIds = findWschatVisibilityObjectIds(flatObjectMetadataMaps);

    if (
      !isDefined(objectIds.conversationObjectMetadataId) &&
      !isDefined(objectIds.callObjectMetadataId)
    ) {
      return undefined;
    }

    const memoized = this.visibilityByAuthContext.get(authContext);

    if (isDefined(memoized)) {
      return memoized;
    }

    const visibility = this.resolveForEmployee(authContext).then(
      (access) =>
        access === FULL_ACCESS ? undefined : { access, ...objectIds },
      (error: unknown) => {
        this.logger.warn(
          `Workspace ${authContext.workspace.id}: member access unavailable, conversations and calls hidden (${error instanceof Error ? error.name : typeof error})`,
        );

        return { access: null, ...objectIds };
      },
    );

    this.visibilityByAuthContext.set(authContext, visibility);

    return visibility;
  }

  private async resolveForEmployee(
    authContext:
      | UserWorkspaceAuthContext
      | PendingActivationUserWorkspaceAuthContext,
  ): Promise<WschatMemberAccess | null | typeof FULL_ACCESS> {
    const workspaceId = authContext.workspace.id;
    const { userWorkspaceRoleMap, flatRoleMaps } =
      await this.workspaceCacheService.getOrRecompute(workspaceId, [
        'userWorkspaceRoleMap',
        'flatRoleMaps',
      ]);
    const hasFullAccess = (
      userWorkspaceRoleMap[authContext.userWorkspaceId] ?? []
    ).some((roleId) => {
      const flatRole = findFlatEntityByIdInFlatEntityMaps({
        flatEntityId: roleId,
        flatEntityMaps: flatRoleMaps,
      });

      return isDefined(flatRole) && isWschatFullAccessRole(flatRole);
    });

    return hasFullAccess
      ? FULL_ACCESS
      : this.memberAccessReadService.find(workspaceId, authContext.user.id);
  }
}
