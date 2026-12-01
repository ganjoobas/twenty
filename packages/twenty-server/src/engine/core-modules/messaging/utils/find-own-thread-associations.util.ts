import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import {
  buildAssociationStateCondition,
  type MyMailAssociationState,
} from 'src/engine/core-modules/messaging/utils/apply-my-timeline-threads-message-conditions.util';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

export type OwnThreadAssociation = {
  id: string;
  messageId: string;
  messageThreadId: string;
  messageChannelId: string;
  messageExternalId: string | null;
  headerMessageId: string | null;
  deletedAt: Date | string | null;
  // Read only once the fields exist; null otherwise
  trashLabels: string[] | null;
  trashExternalId: string | null;
};

// The caller's links (`messageChannelIds` are his own mailboxes only) to living messages of living
// threads; withDeleted() lifts the ORM's deletedAt filter, so every alias states its own
export const findOwnThreadAssociations = async (
  repository: WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>,
  {
    messageThreadIds,
    messageChannelIds,
    associationState,
    withTrashFields,
  }: {
    messageThreadIds: string[];
    messageChannelIds: string[];
    associationState: MyMailAssociationState;
    withTrashFields: boolean;
  },
): Promise<OwnThreadAssociation[]> => {
  if (messageThreadIds.length === 0 || messageChannelIds.length === 0) {
    return [];
  }

  const queryBuilder = repository
    .createQueryBuilder('association')
    .withDeleted()
    .select('association.id', 'id')
    .addSelect('association.messageId', 'messageId')
    .addSelect('association.messageChannelId', 'messageChannelId')
    .addSelect('association.messageExternalId', 'messageExternalId')
    .addSelect('association.deletedAt', 'deletedAt')
    .addSelect('message.messageThreadId', 'messageThreadId')
    .addSelect('message.headerMessageId', 'headerMessageId')
    .innerJoin('association.message', 'message')
    .innerJoin('message.messageThread', 'messageThread')
    .andWhere(buildAssociationStateCondition('association', associationState))
    .andWhere('message.deletedAt IS NULL')
    .andWhere('messageThread.deletedAt IS NULL')
    .andWhere('message.messageThreadId IN (:...messageThreadIds)', {
      messageThreadIds,
    })
    .andWhere('association.messageChannelId IN (:...ownChannelIds)', {
      ownChannelIds: messageChannelIds,
    });

  if (withTrashFields) {
    queryBuilder
      .addSelect('"association"."wschatMailTrashLabels"', 'trashLabels')
      .addSelect(
        '"association"."wschatMailTrashExternalId"',
        'trashExternalId',
      );
  }

  const rows = await queryBuilder.getRawMany<
    Omit<OwnThreadAssociation, 'trashLabels' | 'trashExternalId'> &
      Partial<Pick<OwnThreadAssociation, 'trashLabels' | 'trashExternalId'>>
  >();

  return rows.map((row) => ({
    ...row,
    trashLabels: row.trashLabels ?? null,
    trashExternalId: row.trashExternalId ?? null,
  }));
};

export const groupByThread = (
  associations: OwnThreadAssociation[],
): Map<string, OwnThreadAssociation[]> => {
  const associationsByThread = new Map<string, OwnThreadAssociation[]>();

  for (const association of associations) {
    associationsByThread.set(association.messageThreadId, [
      ...(associationsByThread.get(association.messageThreadId) ?? []),
      association,
    ]);
  }

  return associationsByThread;
};
