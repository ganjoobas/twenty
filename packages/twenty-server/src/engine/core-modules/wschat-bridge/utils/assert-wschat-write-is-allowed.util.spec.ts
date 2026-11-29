import {
  buildTestVisibility,
  OBJECT_IDS,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { assertWschatWriteIsAllowed } from 'src/engine/core-modules/wschat-bridge/utils/assert-wschat-write-is-allowed.util';
import { PermissionsException } from 'src/engine/permissions/permissions.exception';

const write =
  (overrides: Partial<Parameters<typeof assertWschatWriteIsAllowed>[0]>) =>
  () =>
    assertWschatWriteIsAllowed({
      visibility: buildTestVisibility(),
      objectMetadataId: OBJECT_IDS.conversation,
      operationType: 'update',
      updatedColumns: ['name'],
      ...overrides,
    });

describe('assertWschatWriteIsAllowed', () => {
  it.each([OBJECT_IDS.conversation, OBJECT_IDS.call])(
    'refuses a filtered employee creating a record of %s',
    (objectMetadataId) => {
      expect(
        write({
          objectMetadataId,
          operationType: 'create',
          updatedColumns: [],
        }),
      ).toThrow(PermissionsException);
    },
  );

  it.each([
    [OBJECT_IDS.conversation, 'wschatReady'],
    [OBJECT_IDS.conversation, 'wschatAssigneeId'],
    [OBJECT_IDS.conversation, 'wschatGroupKey'],
    [OBJECT_IDS.call, 'wschatViewerIds'],
    [OBJECT_IDS.call, 'wschatOpenToAll'],
  ])(
    'refuses a filtered employee writing a fact of %s (%s)',
    (objectMetadataId, column) => {
      expect(
        write({ objectMetadataId, updatedColumns: ['name', column] }),
      ).toThrow(`${column} written by WSChat only`);
    },
  );

  it('lets a filtered employee change other fields and restore or delete', () => {
    expect(write({ updatedColumns: ['name', 'outcome'] })).not.toThrow();
    expect(
      write({ operationType: 'softDelete', updatedColumns: [] }),
    ).not.toThrow();
    expect(
      write({ operationType: 'destroy', updatedColumns: [] }),
    ).not.toThrow();
  });

  it('lets everyone else write anything (API keys, admins, workflows, system)', () => {
    expect(
      write({
        visibility: undefined,
        operationType: 'create',
        updatedColumns: ['wschatReady', 'wschatAssigneeId'],
      }),
    ).not.toThrow();
  });

  it('does not concern other objects', () => {
    expect(
      write({
        objectMetadataId: OBJECT_IDS.timelineActivity,
        operationType: 'create',
        updatedColumns: ['wschatReady'],
      }),
    ).not.toThrow();
  });
});
