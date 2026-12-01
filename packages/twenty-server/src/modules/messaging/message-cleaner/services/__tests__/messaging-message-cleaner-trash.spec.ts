import { MessagingMessageCleanerService } from 'src/modules/messaging/message-cleaner/services/messaging-message-cleaner.service';

// WSChat fork: a link deleted from «Почта» sits in the CRM trash; it keeps its message alive, and it goes
// with its mailbox
describe('MessagingMessageCleanerService and links in the CRM trash', () => {
  it('should count links in the trash as references to their message', async () => {
    const find = jest.fn(async () => [{ messageId: 'message-1' }]);
    const service = new MessagingMessageCleanerService(
      {} as never,
      {} as never,
      {} as never,
    );

    const referenced = await (
      service as unknown as {
        findReferencedMessageIds: (
          repository: unknown,
          messageIds: string[],
        ) => Promise<string[]>;
      }
    ).findReferencedMessageIds({ find }, ['message-1', 'message-2']);

    expect(referenced).toEqual(['message-1']);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ withDeleted: true }),
    );
  });

  it('should destroy the links in the trash of a mailbox being removed', async () => {
    const rows = [
      { id: 'live', deletedAt: null },
      { id: 'in-trash', deletedAt: new Date() },
    ];
    const repository = {
      find: jest.fn(async ({ withDeleted }: { withDeleted?: boolean }) =>
        rows.filter(
          ({ deletedAt }) => withDeleted === true || deletedAt === null,
        ),
      ),
      delete: jest.fn(async (ids: string[]) => {
        for (const id of ids) {
          rows.splice(
            rows.findIndex((row) => row.id === id),
            1,
          );
        }
      }),
    };
    const workspaceOrmManager = {
      executeTransactionInWorkspaceContext: async (
        work: (scope: unknown) => Promise<void>,
      ) => work({ getRepositoryWithoutPermissionChecks: () => repository }),
    };
    const service = new MessagingMessageCleanerService(
      workspaceOrmManager as never,
      {} as never,
      {} as never,
    );

    await service.deleteMessageChannelMessageAssociationsByChannelId({
      workspaceId: 'workspace-1',
      messageChannelId: 'channel-1',
    });

    expect(rows).toEqual([]);
  });
});
