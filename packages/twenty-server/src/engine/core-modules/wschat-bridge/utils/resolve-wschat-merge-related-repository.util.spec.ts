import { buildTestVisibility } from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { resolveWschatMergeRelatedRepository } from 'src/engine/core-modules/wschat-bridge/utils/resolve-wschat-merge-related-repository.util';
import { PermissionsException } from 'src/engine/permissions/permissions.exception';
import {
  type ORMWorkspaceContext,
  withWorkspaceContext,
} from 'src/engine/twenty-orm/storage/orm-workspace-context.storage';

const buildScope = ({
  visibility,
  linkedCount,
  visibleCount,
}: {
  visibility: WschatRecordVisibility | undefined;
  linkedCount: number;
  visibleCount: number;
}) => {
  const memberRepository = {
    internalContext: {
      wschatRecordVisibility: visibility,
      objectIdByNameSingular: {
        wschatConversation: 'conversation-object-id',
        timelineActivity: 'timeline-activity-object-id',
      },
    },
    count: jest.fn().mockResolvedValue(visibleCount),
  };
  const unrestrictedRepository = {
    count: jest.fn().mockResolvedValue(linkedCount),
  };

  return {
    transactionScope: {
      getRepository: () => memberRepository,
      getRepositoryWithoutPermissionChecks: () => unrestrictedRepository,
    } as never,
    unrestrictedRepository,
  };
};

const resolve = (
  scope: ReturnType<typeof buildScope>,
  objectNameSingular = 'wschatConversation',
  locale = 'ru-RU',
) =>
  withWorkspaceContext(
    {
      authContext: { type: 'user', workspaceMember: { locale } },
    } as unknown as ORMWorkspaceContext,
    () =>
      resolveWschatMergeRelatedRepository({
        transactionScope: scope.transactionScope,
        objectNameSingular,
        joinColumnName: 'personId',
        recordIds: ['kept-person', 'merged-person'],
      }),
  );

describe('resolveWschatMergeRelatedRepository', () => {
  it('moves the conversations without the employee write refusal when he sees all of them', async () => {
    const scope = buildScope({
      visibility: buildTestVisibility(),
      linkedCount: 3,
      visibleCount: 3,
    });

    await expect(resolve(scope)).resolves.toBe(scope.unrestrictedRepository);
  });

  it('refuses the merge in the member’s language when one of them is hidden', async () => {
    const scope = buildScope({
      visibility: buildTestVisibility(),
      linkedCount: 3,
      visibleCount: 2,
    });

    const refusal = await Promise.resolve(resolve(scope)).catch(
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(PermissionsException);
    expect((refusal as PermissionsException).userFriendlyMessage).toMatchObject(
      { message: expect.stringMatching(/^Объединить нельзя/) },
    );
  });

  it.each([
    ['an unfiltered principal', undefined, 'wschatConversation'],
    ['another object', buildTestVisibility(), 'timelineActivity'],
  ])('keeps upstream for %s', async (_, visibility, objectNameSingular) => {
    const scope = buildScope({ visibility, linkedCount: 3, visibleCount: 0 });

    await expect(resolve(scope, objectNameSingular)).resolves.toBeUndefined();
  });
});
