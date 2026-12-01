import chunk from 'lodash.chunk';

import { buildAssociationStateCondition } from 'src/engine/core-modules/messaging/utils/apply-my-timeline-threads-message-conditions.util';
import { writeOwnAssociations } from 'src/engine/core-modules/messaging/utils/write-own-associations.util';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';
import { WSCHAT_MAIL_TRASH_MIRROR_CHUNK_SIZE } from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';

// Put back in the mail app, the message came in again under a new uid as a living link: its deleted
// link in «Корзина» is surplus, destroyed as «Восстановить» destroys twins. Nothing reaches the mailbox
export const destroyWschatMailTrashTwins = async (
  repository: WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>,
  messageChannelId: string,
): Promise<void> => {
  const deleted = await repository
    .createQueryBuilder('association')
    .withDeleted()
    .select('association.id', 'id')
    .addSelect('association.messageId', 'messageId')
    .andWhere('association.messageChannelId = :messageChannelId', {
      messageChannelId,
    })
    .andWhere(buildAssociationStateCondition('association', 'trashed'))
    .getRawMany<{ id: string; messageId: string }>();

  if (deleted.length === 0) {
    return;
  }

  const livingMessageIds = new Set<string>();

  for (const messageIds of chunk(
    [...new Set(deleted.map(({ messageId }) => messageId))],
    WSCHAT_MAIL_TRASH_MIRROR_CHUNK_SIZE,
  )) {
    const living = await repository
      .createQueryBuilder('association')
      .withDeleted()
      .select('association.messageId', 'messageId')
      .andWhere('association.messageChannelId = :messageChannelId', {
        messageChannelId,
      })
      .andWhere(buildAssociationStateCondition('association', 'live'))
      .andWhere('association.messageId IN (:...messageIds)', { messageIds })
      .getRawMany<{ messageId: string }>();

    living.forEach(({ messageId }) => livingMessageIds.add(messageId));
  }

  await writeOwnAssociations(repository, {
    associationIds: deleted
      .filter(({ messageId }) => livingMessageIds.has(messageId))
      .map(({ id }) => id),
    messageChannelIds: [messageChannelId],
    write: { kind: 'destroy' },
  });
};
