import {
  buildTestVisibility,
  OBJECT_IDS,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { assertWschatWriteIsAllowed } from 'src/engine/core-modules/wschat-bridge/utils/assert-wschat-write-is-allowed.util';
import { PermissionsException } from 'src/engine/permissions/permissions.exception';

describe('assertWschatWriteIsAllowed', () => {
  it.each([OBJECT_IDS.conversation, OBJECT_IDS.call])(
    'refuses every write of a filtered employee on %s',
    (objectMetadataId) => {
      expect(() =>
        assertWschatWriteIsAllowed({
          visibility: buildTestVisibility(),
          objectMetadataId,
        }),
      ).toThrow(PermissionsException);
    },
  );

  it('lets everyone else write them (API keys, admins, workflows, system)', () => {
    expect(() =>
      assertWschatWriteIsAllowed({
        visibility: undefined,
        objectMetadataId: OBJECT_IDS.conversation,
      }),
    ).not.toThrow();
  });

  it('does not concern other objects', () => {
    expect(() =>
      assertWschatWriteIsAllowed({
        visibility: buildTestVisibility(),
        objectMetadataId: OBJECT_IDS.timelineActivity,
      }),
    ).not.toThrow();
  });
});
