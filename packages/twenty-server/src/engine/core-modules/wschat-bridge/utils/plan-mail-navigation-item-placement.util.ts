import { isDefined } from 'twenty-shared/utils';

type PlacedItem = {
  id: string;
  universalIdentifier: string;
  userWorkspaceId: string | null;
  parentId: string | null;
  position: number;
};

// Right after the last anchor still in the workspace menu, between it and its next sibling;
// with no anchor left, first in the fallback section (or at the top level when it is gone too)
export const planMailNavigationItemPlacement = ({
  items,
  anchorUniversalIdentifiers,
  fallbackParentUniversalIdentifier,
}: {
  items: PlacedItem[];
  anchorUniversalIdentifiers: readonly string[];
  fallbackParentUniversalIdentifier: string;
}): { parentId: string | null; position: number } => {
  const workspaceItems = items.filter(
    (item) => !isDefined(item.userWorkspaceId),
  );
  const anchors = workspaceItems.filter((item) =>
    anchorUniversalIdentifiers.includes(item.universalIdentifier),
  );
  const parentId = isDefined(anchors[0])
    ? anchors[0].parentId
    : (workspaceItems.find(
        (item) =>
          item.universalIdentifier === fallbackParentUniversalIdentifier,
      )?.id ?? null);
  const siblingPositions = workspaceItems
    .filter((item) => item.parentId === parentId)
    .map((item) => item.position);
  const anchorPositions = anchors
    .filter((item) => item.parentId === parentId)
    .map((item) => item.position);

  if (anchorPositions.length === 0) {
    return {
      parentId,
      position:
        siblingPositions.length > 0 ? Math.min(...siblingPositions) - 1 : 0,
    };
  }

  const after = Math.max(...anchorPositions);
  const nextPositions = siblingPositions.filter((position) => position > after);

  return {
    parentId,
    position:
      nextPositions.length > 0
        ? (after + Math.min(...nextPositions)) / 2
        : after + 1,
  };
};
