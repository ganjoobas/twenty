import { STANDARD_NAVIGATION_MENU_ITEM_UNIVERSAL_IDENTIFIERS } from 'twenty-shared/metadata';
import { NavigationMenuItemType } from 'twenty-shared/types';

import { WSCHAT_BRIDGE_MAIL_NAVIGATION_ITEM } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-starter-layout.constant';
import { WschatBridgeMailNavigationService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-mail-navigation.service';
import { planMailNavigationItemPlacement } from 'src/engine/core-modules/wschat-bridge/utils/plan-mail-navigation-item-placement.util';
import { STANDARD_NAVIGATION_MENU_ITEMS } from 'src/engine/workspace-manager/twenty-standard-application/constants/standard-navigation-menu-item.constant';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const SECTION_UID =
  STANDARD_NAVIGATION_MENU_ITEM_UNIVERSAL_IDENTIFIERS.workspaceSection
    .universalIdentifier;

type Item = {
  id: string;
  universalIdentifier: string;
  type: NavigationMenuItemType;
  userWorkspaceId: string | null;
  parentId: string | null;
  position: number;
  link: string | null;
};

const item = (overrides: Partial<Item> & { id: string }): Item => ({
  universalIdentifier: overrides.id,
  type: NavigationMenuItemType.OBJECT,
  userWorkspaceId: null,
  parentId: 'section',
  position: 0,
  link: null,
  ...overrides,
});

const STANDARD_MENU: Item[] = [
  item({
    id: 'section',
    universalIdentifier: SECTION_UID,
    type: NavigationMenuItemType.SECTION,
    parentId: null,
  }),
  item({
    id: 'companies',
    universalIdentifier:
      STANDARD_NAVIGATION_MENU_ITEMS.allCompanies.universalIdentifier,
    position: 0,
  }),
  item({
    id: 'people',
    universalIdentifier:
      STANDARD_NAVIGATION_MENU_ITEMS.allPeople.universalIdentifier,
    position: 1,
  }),
  item({ id: 'opportunities', position: 2 }),
];

const buildService = (items: Item[]) => {
  const run = jest.fn(async () => ({ status: 'success' }));
  const byUniversalIdentifier = Object.fromEntries(
    items.map((menuItem) => [menuItem.universalIdentifier, menuItem]),
  );
  const service = new WschatBridgeMailNavigationService(
    {
      getOrRecompute: jest.fn(async () => ({
        flatNavigationMenuItemMaps: {
          byUniversalIdentifier,
          universalIdentifierById: Object.fromEntries(
            items.map((menuItem) => [
              menuItem.id,
              menuItem.universalIdentifier,
            ]),
          ),
          byUserWorkspaceIdAndParentId: {},
        },
        flatObjectMetadataMaps: {
          byUniversalIdentifier: {},
          universalIdentifierById: {},
        },
        flatViewMaps: {
          byUniversalIdentifier: {},
          universalIdentifierById: {},
        },
        flatPageLayoutMaps: {
          byUniversalIdentifier: {},
          universalIdentifierById: {},
        },
        flatAgentChatChannelMaps: {
          byUniversalIdentifier: {},
          universalIdentifierById: {},
        },
        flatWorkflowMaps: {
          byUniversalIdentifier: {},
          universalIdentifierById: {},
        },
        flatAgentMaps: {
          byUniversalIdentifier: {},
          universalIdentifierById: {},
        },
      })),
    } as never,
    {
      findWorkspaceTwentyStandardAndCustomApplicationOrThrow: jest.fn(
        async () => ({
          workspaceCustomFlatApplication: {
            id: 'custom-app',
            universalIdentifier: 'custom-app-uid',
          },
        }),
      ),
    } as never,
    { validateBuildAndRunWorkspaceMigration: run } as never,
  );

  const created = () =>
    (
      run.mock.calls[0] as unknown as [
        {
          allFlatEntityOperationByMetadataName: {
            navigationMenuItem: {
              flatEntityToCreate: Record<string, unknown>[];
            };
          };
        },
      ]
    )[0].allFlatEntityOperationByMetadataName.navigationMenuItem
      .flatEntityToCreate;

  return { service, run, created };
};

describe('WschatBridgeMailNavigationService', () => {
  it('should add «Почта» after People, for every member of the workspace', async () => {
    const { service, created } = buildService(STANDARD_MENU);

    const result = await service.apply({
      workspaceId: WORKSPACE_ID,
      locale: 'ru',
    });

    expect(result).toEqual({ created: ['navigation.mail'], skipped: [] });
    expect(created()).toEqual([
      expect.objectContaining({
        type: NavigationMenuItemType.LINK,
        universalIdentifier:
          WSCHAT_BRIDGE_MAIL_NAVIGATION_ITEM.universalIdentifier,
        name: 'Почта',
        link: '/mail',
        icon: 'IconMail',
        parentId: 'section',
        parentUniversalIdentifier: SECTION_UID,
        position: 1.5,
        userWorkspaceId: null,
        applicationId: 'custom-app',
        workspaceId: WORKSPACE_ID,
      }),
    ]);
  });

  it('should name it in English for an English workspace', async () => {
    const { service, created } = buildService(STANDARD_MENU);

    await service.apply({ workspaceId: WORKSPACE_ID, locale: 'en' });

    expect(created()[0]).toMatchObject({ name: 'Mail' });
  });

  it('should not create it twice after a run that stopped part-way', async () => {
    const { service, run } = buildService([
      ...STANDARD_MENU,
      item({
        id: 'mail',
        universalIdentifier:
          WSCHAT_BRIDGE_MAIL_NAVIGATION_ITEM.universalIdentifier,
        type: NavigationMenuItemType.LINK,
        link: '/mail',
      }),
    ]);

    expect(
      await service.apply({ workspaceId: WORKSPACE_ID, locale: 'ru' }),
    ).toEqual({ created: [], skipped: [] });
    expect(run).not.toHaveBeenCalled();
  });

  it('should skip a workspace that already links the page itself', async () => {
    const { service, run } = buildService([
      ...STANDARD_MENU,
      item({
        id: 'own-mail',
        type: NavigationMenuItemType.LINK,
        link: ' /mail ',
      }),
    ]);

    expect(
      await service.apply({ workspaceId: WORKSPACE_ID, locale: 'ru' }),
    ).toEqual({ created: [], skipped: ['navigation.mail'] });
    expect(run).not.toHaveBeenCalled();
  });

  it('should fail loudly when the migration is refused', async () => {
    const { service, run } = buildService(STANDARD_MENU);

    run.mockResolvedValueOnce({ status: 'fail' } as never);

    await expect(
      service.apply({ workspaceId: WORKSPACE_ID, locale: 'ru' }),
    ).rejects.toThrow();
  });
});

describe('planMailNavigationItemPlacement', () => {
  const anchors = WSCHAT_BRIDGE_MAIL_NAVIGATION_ITEM.anchorUniversalIdentifiers;

  it('should go last when People is the last item of the section', () => {
    expect(
      planMailNavigationItemPlacement({
        items: STANDARD_MENU.filter(({ id }) => id !== 'opportunities'),
        anchorUniversalIdentifiers: anchors,
        fallbackParentUniversalIdentifier: SECTION_UID,
      }),
    ).toEqual({ parentId: 'section', position: 2 });
  });

  it('should follow Companies when People was removed, ignoring personal items', () => {
    expect(
      planMailNavigationItemPlacement({
        items: [
          ...STANDARD_MENU.filter(({ id }) => id !== 'people'),
          item({ id: 'personal', userWorkspaceId: 'member', position: 0.5 }),
        ],
        anchorUniversalIdentifiers: anchors,
        fallbackParentUniversalIdentifier: SECTION_UID,
      }),
    ).toEqual({ parentId: 'section', position: 1 });
  });

  it('should go first in the workspace section when neither anchor is left', () => {
    expect(
      planMailNavigationItemPlacement({
        items: STANDARD_MENU.filter(
          ({ id }) => id !== 'people' && id !== 'companies',
        ),
        anchorUniversalIdentifiers: anchors,
        fallbackParentUniversalIdentifier: SECTION_UID,
      }),
    ).toEqual({ parentId: 'section', position: 1 });
  });
});
