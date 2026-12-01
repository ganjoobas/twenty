import { buildWschatMailLabelOptions } from '@/wschat/utils/buildWschatMailLabelOptions';

const CATEGORY_TITLES = {
  PRIMARY: 'Primary',
  PROMOTIONS: 'Promotions',
  SOCIAL: 'Social',
  UPDATES: 'Updates',
  FORUMS: 'Forums',
};

const build = (
  categories: Parameters<typeof buildWschatMailLabelOptions>[0]['categories'],
  folderNames: string[],
) =>
  buildWschatMailLabelOptions({
    categories,
    folderNames,
    categoryTitles: CATEGORY_TITLES,
    allTitle: 'All',
  });

describe('buildWschatMailLabelOptions', () => {
  it('should lead with the Gmail categories, then other mailboxes folders', () => {
    expect(build(['PRIMARY', 'UPDATES'], ['Work'])).toEqual([
      {
        value: 'category:PRIMARY',
        title: 'Primary',
        label: { category: 'PRIMARY' },
      },
      {
        value: 'category:UPDATES',
        title: 'Updates',
        label: { category: 'UPDATES' },
      },
      { value: 'folder:Work', title: 'Work', label: { folderName: 'Work' } },
    ]);
  });

  it('should lead with «All», which filters nothing, when there are folders but no categories', () => {
    expect(build([], ['INBOX', 'Work'])).toEqual([
      { value: 'all', title: 'All', label: null },
      { value: 'folder:INBOX', title: 'INBOX', label: { folderName: 'INBOX' } },
      { value: 'folder:Work', title: 'Work', label: { folderName: 'Work' } },
    ]);
  });

  it('should offer nothing when there is nothing to sort by', () => {
    expect(build([], [])).toEqual([]);
  });
});
