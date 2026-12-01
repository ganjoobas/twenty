import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';

// Every association of the folder gets the categories whose search found its uid, in a fixed order;
// one found in none gets an empty list (checked, in no tab)
export const assignWschatMailCategories = ({
  associationIdsByUid,
  uidsByCategory,
}: {
  associationIdsByUid: Map<number, string[]>;
  uidsByCategory: Map<MyMailCategory, number[]>;
}): Map<string, MyMailCategory[]> => {
  const foundUidsByCategory = [...uidsByCategory.entries()].map(
    ([category, uids]) => [category, new Set(uids)] as const,
  );
  const categoriesByAssociationId = new Map<string, MyMailCategory[]>();

  for (const [uid, associationIds] of associationIdsByUid) {
    const categories = Object.values(MyMailCategory).filter((category) =>
      foundUidsByCategory.some(
        ([foundCategory, foundUids]) =>
          foundCategory === category && foundUids.has(uid),
      ),
    );

    for (const associationId of associationIds) {
      categoriesByAssociationId.set(associationId, categories);
    }
  }

  return categoriesByAssociationId;
};
