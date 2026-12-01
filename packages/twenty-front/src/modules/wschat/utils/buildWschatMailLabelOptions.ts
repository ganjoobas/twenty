import {
  type WschatMailCategory,
  type WschatMailLabel,
} from '@/wschat/types/WschatMyTimelineThread';

export type WschatMailLabelOption = {
  value: string;
  title: string;
  label: WschatMailLabel | null;
};

// Gmail categories first («Несортированные» leads), or «Все» when there are none; then other mailboxes' folders.
// Nothing to sort by: no options, and the page shows no row
export const buildWschatMailLabelOptions = ({
  categories,
  folderNames,
  categoryTitles,
  allTitle,
}: {
  categories: WschatMailCategory[];
  folderNames: string[];
  categoryTitles: Record<WschatMailCategory, string>;
  allTitle: string;
}): WschatMailLabelOption[] => {
  if (categories.length === 0 && folderNames.length === 0) {
    return [];
  }

  const leading: WschatMailLabelOption[] =
    categories.length > 0
      ? categories.map((category) => ({
          value: `category:${category}`,
          title: categoryTitles[category],
          label: { category },
        }))
      : [{ value: 'all', title: allTitle, label: null }];

  return [
    ...leading,
    ...folderNames.map((folderName) => ({
      value: `folder:${folderName}`,
      title: folderName,
      label: { folderName },
    })),
  ];
};
