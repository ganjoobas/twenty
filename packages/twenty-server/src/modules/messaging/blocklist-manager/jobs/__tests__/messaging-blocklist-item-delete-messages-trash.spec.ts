import { BlocklistItemDeleteMessagesJob } from 'src/modules/messaging/blocklist-manager/jobs/messaging-blocklist-item-delete-messages.job';

// WSChat fork: a blocked sender's messages leave the CRM trash of «Почта» too
describe('BlocklistItemDeleteMessagesJob and links in the CRM trash', () => {
  it('should destroy the blocked sender links in the trash as well', async () => {
    const rows = [
      { id: 'live', messageId: 'message-1', deletedAt: null },
      { id: 'in-trash', messageId: 'message-2', deletedAt: new Date() },
    ];
    const associationRepository = {
      find: jest.fn(async ({ withDeleted }: { withDeleted?: boolean }) =>
        rows.filter(
          ({ deletedAt }) => withDeleted === true || deletedAt === null,
        ),
      ),
      delete: jest.fn(async (ids: string[]) => ids),
    };
    const participantRepository = {
      find: jest.fn(async () => [
        { messageId: 'message-1' },
        { messageId: 'message-2' },
      ]),
    };
    const workspaceOrmManager = {
      getRepositoryWithoutPermissionChecks: (name: string) =>
        name === 'messageParticipant'
          ? participantRepository
          : associationRepository,
    };
    const job = new BlocklistItemDeleteMessagesJob(
      {} as never,
      workspaceOrmManager as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await (
      job as unknown as {
        deleteMessagesForMessageChannels: (args: unknown) => Promise<void>;
      }
    ).deleteMessagesForMessageChannels({
      messageChannels: [
        { id: 'channel-1', handle: 'me@company.com', connectedAccount: null },
      ],
      handles: ['spam@example.com'],
    });

    expect(associationRepository.delete).toHaveBeenCalledWith([
      'live',
      'in-trash',
    ]);
  });
});
