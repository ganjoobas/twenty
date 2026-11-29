import {
  buildTestVisibility,
  flatObjectMetadataMaps,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { type WschatRecordVisibility } from 'src/engine/core-modules/wschat-bridge/types/wschat-record-visibility.type';
import { isWschatRecordReadable } from 'src/engine/core-modules/wschat-bridge/utils/is-wschat-record-readable.util';

const buildManager = ({
  visibility,
  exists,
}: {
  visibility: WschatRecordVisibility | undefined;
  exists: boolean;
}) => {
  const repository = {
    internalContext: { wschatRecordVisibility: visibility },
    exists: jest.fn().mockResolvedValue(exists),
  };

  return {
    repository,
    workspaceOrmManager: {
      executeInWorkspaceContext: jest.fn(async (work) => work()),
      getRepository: jest.fn(() => repository),
    } as never,
  };
};

const isReadable = (
  workspaceOrmManager: never,
  objectNameSingular = 'wschatConversation',
) =>
  isWschatRecordReadable({
    workspaceOrmManager,
    flatObjectMetadataMaps,
    objectNameSingular,
    recordId: 'record-id',
  });

describe('isWschatRecordReadable', () => {
  it('reads a hidden conversation as missing, through the member’s repository', async () => {
    const { workspaceOrmManager, repository } = buildManager({
      visibility: buildTestVisibility(),
      exists: false,
    });

    await expect(isReadable(workspaceOrmManager)).resolves.toBe(false);
    expect(repository.exists).toHaveBeenCalledWith({
      where: { id: 'record-id' },
      withDeleted: true,
    });
  });

  it('reads a visible one', async () => {
    const { workspaceOrmManager } = buildManager({
      visibility: buildTestVisibility(),
      exists: true,
    });

    await expect(isReadable(workspaceOrmManager)).resolves.toBe(true);
  });

  it('asks nothing for an unfiltered principal or another object', async () => {
    const unfiltered = buildManager({ visibility: undefined, exists: false });
    const otherObject = buildManager({
      visibility: buildTestVisibility(),
      exists: false,
    });

    await expect(isReadable(unfiltered.workspaceOrmManager)).resolves.toBe(
      true,
    );
    await expect(
      isReadable(otherObject.workspaceOrmManager, 'person'),
    ).resolves.toBe(true);
    expect(unfiltered.repository.exists).not.toHaveBeenCalled();
    expect(otherObject.repository.exists).not.toHaveBeenCalled();
  });
});
