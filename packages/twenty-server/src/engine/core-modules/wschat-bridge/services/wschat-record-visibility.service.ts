import { Injectable } from '@nestjs/common';

import { isDefined } from 'twenty-shared/utils';

import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';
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

// Who the WSChat visibility rule applies to, decided once per workspace context (README, "Record visibility")
@Injectable()
export class WschatRecordVisibilityService {
  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly memberAccessReadService: WschatMemberAccessReadService,
  ) {}

  // undefined: not filtered (not an employee, a full-access role, or a workspace without our objects)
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

    if (hasFullAccess) {
      return undefined;
    }

    return {
      access: await this.memberAccessReadService.find(
        workspaceId,
        authContext.user.id,
      ),
      ...objectIds,
    };
  }
}
