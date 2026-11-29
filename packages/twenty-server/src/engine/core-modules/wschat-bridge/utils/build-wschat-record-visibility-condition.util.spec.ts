import {
  buildTestVisibility,
  getTestTableShape,
  MEMBER_ACCESS,
  OBJECT_IDS,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { buildWschatRecordVisibilityCondition } from 'src/engine/core-modules/wschat-bridge/utils/build-wschat-record-visibility-condition.util';
import { type WorkspaceTableShape } from 'src/engine/twenty-orm/table-shape/types/workspace-table-shape.type';

const buildCondition = ({
  objectMetadataId,
  visibility = buildTestVisibility(),
  getTableShape = getTestTableShape,
}: {
  objectMetadataId: string;
  visibility?: ReturnType<typeof buildTestVisibility>;
  getTableShape?: (objectMetadataId: string) => WorkspaceTableShape;
}) =>
  buildWschatRecordVisibilityCondition({
    visibility,
    alias: 'record',
    tableShape: getTableShape(objectMetadataId),
    getTableShape,
  });

const withoutColumn = (
  objectMetadataId: string,
  columnName: string,
): ((id: string) => WorkspaceTableShape) => {
  return (id) => {
    const tableShape = getTestTableShape(id);

    if (id !== objectMetadataId) {
      return tableShape;
    }

    const { [columnName]: _removed, ...columnShapeByColumnName } =
      tableShape.columnShapeByColumnName;

    return { ...tableShape, columnShapeByColumnName };
  };
};

describe('buildWschatRecordVisibilityCondition', () => {
  it('is absent when the principal is not filtered', () => {
    expect(
      buildWschatRecordVisibilityCondition({
        visibility: undefined,
        alias: 'record',
        tableShape: getTestTableShape(OBJECT_IDS.conversation),
        getTableShape: getTestTableShape,
      }),
    ).toBeUndefined();
  });

  it('is absent for an object that neither is nor points at a conversation or a call', () => {
    expect(
      buildCondition({ objectMetadataId: OBJECT_IDS.person }),
    ).toBeUndefined();
  });

  it('is absent for calls of an employee who sees everything', () => {
    expect(
      buildCondition({
        objectMetadataId: OBJECT_IDS.call,
        visibility: buildTestVisibility({ ...MEMBER_ACCESS, seesAll: true }),
      }),
    ).toBeUndefined();
  });

  it('hides everything of an object that lacks a fact column instead of failing the query', () => {
    expect(
      buildCondition({
        objectMetadataId: OBJECT_IDS.conversation,
        getTableShape: withoutColumn(
          OBJECT_IDS.conversation,
          'wschatHandoffId',
        ),
      }),
    ).toEqual({ sql: 'FALSE', parameters: {} });
  });

  it('keeps only rows pointing at nothing when the target lacks a fact column', () => {
    const condition = buildCondition({
      objectMetadataId: OBJECT_IDS.timelineActivity,
      getTableShape: withoutColumn(OBJECT_IDS.call, 'wschatViewerIds'),
    });

    expect(condition?.sql).toContain(
      '("record"."targetWschatCallId" IS NULL OR EXISTS (SELECT 1 FROM "workspace_1wgvd1infn4znbq9v55ocs03e"."_wschatCall" AS "wschatVisibleTarget" WHERE "wschatVisibleTarget"."id" = "record"."targetWschatCallId" AND FALSE))',
    );
  });

  it('checks every foreign key of a child row against its own target', () => {
    const condition = buildCondition({
      objectMetadataId: OBJECT_IDS.timelineActivity,
    });

    expect(condition?.sql.split(' AND ("record"."')).toHaveLength(2);
    expect(condition?.parameters).toEqual({
      wschatGroupKeys: MEMBER_ACCESS.groupKeys,
      wschatMembershipId: MEMBER_ACCESS.membershipId,
      wschatQueueIds: MEMBER_ACCESS.queueIds,
    });
  });

  it("does not hide a call because of its conversation's rule", () => {
    expect(
      buildCondition({ objectMetadataId: OBJECT_IDS.call })?.sql,
    ).not.toContain('conversationId');
  });
});
