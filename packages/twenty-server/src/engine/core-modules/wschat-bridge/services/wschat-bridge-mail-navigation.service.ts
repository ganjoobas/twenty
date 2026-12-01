import { Injectable } from '@nestjs/common';

import { STANDARD_NAVIGATION_MENU_ITEM_UNIVERSAL_IDENTIFIERS } from 'twenty-shared/metadata';
import { NavigationMenuItemType } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import { ApplicationService } from 'src/engine/core-modules/application/application.service';
import { type WschatBridgeLocale } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';
import { WSCHAT_BRIDGE_MAIL_NAVIGATION_ITEM } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-starter-layout.constant';
import { planMailNavigationItemPlacement } from 'src/engine/core-modules/wschat-bridge/utils/plan-mail-navigation-item-placement.util';
import { retryWhileSchemaBusy } from 'src/engine/core-modules/wschat-bridge/utils/schema-busy-retry.util';
import { fromCreateNavigationMenuItemInputToFlatNavigationMenuItemToCreate } from 'src/engine/metadata-modules/flat-navigation-menu-item/utils/from-create-navigation-menu-item-input-to-flat-navigation-menu-item-to-create.util';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { WorkspaceMigrationBuilderException } from 'src/engine/workspace-manager/workspace-migration/exceptions/workspace-migration-builder-exception';
import { WorkspaceMigrationValidateBuildAndRunService } from 'src/engine/workspace-manager/workspace-migration/services/workspace-migration-validate-build-and-run-service';

// «Почта» in the workspace menu (README, "Mail"): a LINK item to the front page /mail, owned by the
// workspace custom application. Called once per workspace by the starter layout, so a deleted item stays deleted
@Injectable()
export class WschatBridgeMailNavigationService {
  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly applicationService: ApplicationService,
    private readonly workspaceMigrationValidateBuildAndRunService: WorkspaceMigrationValidateBuildAndRunService,
  ) {}

  async apply({
    workspaceId,
    locale,
  }: {
    workspaceId: string;
    locale: WschatBridgeLocale;
  }): Promise<{ created: string[]; skipped: string[] }> {
    const definition = WSCHAT_BRIDGE_MAIL_NAVIGATION_ITEM;
    const maps = await this.workspaceCacheService.getOrRecompute(workspaceId, [
      'flatNavigationMenuItemMaps',
      'flatObjectMetadataMaps',
      'flatViewMaps',
      'flatPageLayoutMaps',
      'flatAgentChatChannelMaps',
      'flatWorkflowMaps',
      'flatAgentMaps',
    ]);
    const items = Object.values(
      maps.flatNavigationMenuItemMaps.byUniversalIdentifier,
    ).filter(isDefined);

    // Ours from a run that stopped before recording its version
    if (
      items.some(
        (item) => item.universalIdentifier === definition.universalIdentifier,
      )
    ) {
      return { created: [], skipped: [] };
    }

    // The company already links the page itself
    if (
      items.some(
        (item) =>
          item.type === NavigationMenuItemType.LINK &&
          !isDefined(item.userWorkspaceId) &&
          item.link?.trim() === definition.link,
      )
    ) {
      return { created: [], skipped: [definition.reportName] };
    }

    const { workspaceCustomFlatApplication } =
      await this.applicationService.findWorkspaceTwentyStandardAndCustomApplicationOrThrow(
        { workspaceId },
      );
    const { parentId, position } = planMailNavigationItemPlacement({
      items,
      anchorUniversalIdentifiers: definition.anchorUniversalIdentifiers,
      fallbackParentUniversalIdentifier:
        STANDARD_NAVIGATION_MENU_ITEM_UNIVERSAL_IDENTIFIERS.workspaceSection
          .universalIdentifier,
    });

    const flatNavigationMenuItem = {
      ...fromCreateNavigationMenuItemInputToFlatNavigationMenuItemToCreate({
        createNavigationMenuItemInput: {
          type: NavigationMenuItemType.LINK,
          name: definition.name[locale],
          link: definition.link,
          icon: definition.icon,
          position,
          ...(isDefined(parentId) ? { parentId } : {}),
        },
        workspaceId,
        flatApplication: workspaceCustomFlatApplication,
        flatNavigationMenuItemMaps: maps.flatNavigationMenuItemMaps,
        flatObjectMetadataMaps: maps.flatObjectMetadataMaps,
        flatViewMaps: maps.flatViewMaps,
        flatPageLayoutMaps: maps.flatPageLayoutMaps,
        flatAgentChatChannelMaps: maps.flatAgentChatChannelMaps,
        flatWorkflowMaps: maps.flatWorkflowMaps,
        flatAgentMaps: maps.flatAgentMaps,
      }),
      universalIdentifier: definition.universalIdentifier,
    };

    const result = await retryWhileSchemaBusy(() =>
      this.workspaceMigrationValidateBuildAndRunService.validateBuildAndRunWorkspaceMigration(
        {
          allFlatEntityOperationByMetadataName: {
            navigationMenuItem: {
              flatEntityToCreate: [flatNavigationMenuItem],
              flatEntityToDelete: [],
              flatEntityToUpdate: [],
            },
          },
          workspaceId,
          isSystemBuild: false,
          applicationUniversalIdentifier:
            workspaceCustomFlatApplication.universalIdentifier,
        },
      ),
    );

    if (result.status === 'fail') {
      throw new WorkspaceMigrationBuilderException(
        result,
        `${definition.reportName}: workspace migration failed`,
      );
    }

    return { created: [definition.reportName], skipped: [] };
  }
}
