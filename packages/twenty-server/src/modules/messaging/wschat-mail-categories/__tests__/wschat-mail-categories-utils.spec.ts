import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { assignWschatMailCategories } from 'src/modules/messaging/wschat-mail-categories/utils/assign-wschat-mail-categories.util';
import {
  groupImapUidsByFolder,
  toImapUidRange,
} from 'src/modules/messaging/wschat-mail-categories/utils/group-imap-uids-by-folder.util';

describe('groupImapUidsByFolder', () => {
  it('should group association ids by folder and uid, keeping a colon inside the folder path', () => {
    const { uidsByFolder, unparsedAssociationIds } = groupImapUidsByFolder([
      { id: 'a1', messageExternalId: '[Gmail]/All Mail:12' },
      { id: 'a2', messageExternalId: '[Gmail]/All Mail:40' },
      { id: 'a3', messageExternalId: 'INBOX:12' },
      { id: 'a4', messageExternalId: 'Work:2026:7' },
      { id: 'a5', messageExternalId: '[Gmail]/All Mail:12' },
      { id: 'a6', messageExternalId: null },
      { id: 'a7', messageExternalId: 'no-uid' },
    ]);

    expect([...uidsByFolder.keys()]).toEqual([
      '[Gmail]/All Mail',
      'INBOX',
      'Work:2026',
    ]);
    expect(uidsByFolder.get('[Gmail]/All Mail')).toEqual(
      new Map([
        [12, ['a1', 'a5']],
        [40, ['a2']],
      ]),
    );
    expect(uidsByFolder.get('Work:2026')).toEqual(new Map([[7, ['a4']]]));
    expect(unparsedAssociationIds).toEqual(['a6', 'a7']);
  });

  it('should cover every uid with one range', () => {
    expect(toImapUidRange([40, 12, 33])).toBe('12:40');
    expect(toImapUidRange([5])).toBe('5:5');
  });
});

describe('assignWschatMailCategories', () => {
  it('should give each message every category it was found in, and an empty list when none', () => {
    const result = assignWschatMailCategories({
      associationIdsByUid: new Map([
        [12, ['a1', 'a5']],
        [40, ['a2']],
        [41, ['a3']],
      ]),
      uidsByCategory: new Map([
        [MyMailCategory.PRIMARY, [12, 99]],
        [MyMailCategory.PROMOTIONS, [40]],
        [MyMailCategory.SOCIAL, []],
        [MyMailCategory.UPDATES, [12, 13]],
        [MyMailCategory.FORUMS, []],
      ]),
    });

    expect(result).toEqual(
      new Map([
        ['a1', [MyMailCategory.PRIMARY, MyMailCategory.UPDATES]],
        ['a5', [MyMailCategory.PRIMARY, MyMailCategory.UPDATES]],
        ['a2', [MyMailCategory.PROMOTIONS]],
        ['a3', []],
      ]),
    );
  });
});
