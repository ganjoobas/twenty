import { buildAssociationStateCondition } from 'src/engine/core-modules/messaging/utils/apply-my-timeline-threads-message-conditions.util';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { type MessageDirection } from 'src/modules/messaging/common/enums/message-direction.enum';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

export type LiveMailboxAssociation = {
  id: string;
  messageExternalId: string | null;
  direction: MessageDirection;
  headerMessageId: string | null;
  // Not null: an interrupted «И в почтовом ящике» already kept the message's real labels
  trashLabels: string[] | null;
};

// Called only once the trash fields exist. IN is exact equality: a Message-ID that only contains another one never matches it
export const findLiveAssociationsByHeaderMessageId = async (
  repository: WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>,
  {
    messageChannelId,
    headerMessageIds,
  }: { messageChannelId: string; headerMessageIds: string[] },
): Promise<LiveMailboxAssociation[]> => {
  if (headerMessageIds.length === 0) {
    return [];
  }

  return repository
    .createQueryBuilder('association')
    .withDeleted()
    .select('association.id', 'id')
    .addSelect('association.messageExternalId', 'messageExternalId')
    .addSelect('association.direction', 'direction')
    .addSelect('message.headerMessageId', 'headerMessageId')
    .addSelect('"association"."wschatMailTrashLabels"', 'trashLabels')
    .innerJoin('association.message', 'message')
    .andWhere('association.messageChannelId = :messageChannelId', {
      messageChannelId,
    })
    .andWhere(buildAssociationStateCondition('association', 'live'))
    .andWhere('message.deletedAt IS NULL')
    .andWhere('message.headerMessageId IN (:...headerMessageIds)', {
      headerMessageIds,
    })
    .getRawMany<LiveMailboxAssociation>();
};
