import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

export type OwnMessage = { text: string | null; subject: string | null };

// A living message of a living thread linked to one of the caller's own mailboxes; a link in
// «Корзина» counts too, as a message there can still be read
export const findOwnMessage = async (
  repository: WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>,
  {
    messageId,
    messageChannelIds,
  }: { messageId: string; messageChannelIds: string[] },
): Promise<OwnMessage | null> => {
  if (messageChannelIds.length === 0) {
    return null;
  }

  const row = await repository
    .createQueryBuilder('association')
    .withDeleted()
    .select('message.text', 'text')
    .addSelect('message.subject', 'subject')
    .innerJoin('association.message', 'message')
    .innerJoin('message.messageThread', 'messageThread')
    .andWhere('message.deletedAt IS NULL')
    .andWhere('messageThread.deletedAt IS NULL')
    .andWhere('association.messageId = :messageId', { messageId })
    .andWhere('association.messageChannelId IN (:...ownChannelIds)', {
      ownChannelIds: messageChannelIds,
    })
    .limit(1)
    .getRawOne<OwnMessage>();

  return row ?? null;
};
