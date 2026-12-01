import chunk from 'lodash.chunk';
import { In } from 'typeorm';

import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

// The records API refuses a write of more than QUERY_MAX_RECORDS (200) rows
const OWN_ASSOCIATIONS_WRITE_CHUNK_SIZE = 100;

type AssociationRepository =
  WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>;

export type OwnAssociationWrite =
  | { kind: 'soft-delete' }
  | { kind: 'restore' }
  | { kind: 'destroy' }
  | { kind: 'update'; values: Record<string, unknown> };

// Every write is also bound to the caller's own mailboxes, whatever ids reach it
export const writeOwnAssociations = async (
  repository: AssociationRepository,
  {
    associationIds,
    messageChannelIds,
    write,
  }: {
    associationIds: string[];
    messageChannelIds: string[];
    write: OwnAssociationWrite;
  },
): Promise<void> => {
  for (const associationIdsChunk of chunk(
    associationIds,
    OWN_ASSOCIATIONS_WRITE_CHUNK_SIZE,
  )) {
    const criteria = {
      id: In(associationIdsChunk),
      messageChannelId: In(messageChannelIds),
    };

    switch (write.kind) {
      case 'soft-delete':
        await repository.softDelete(criteria);
        break;
      case 'restore':
        await repository.restore(criteria);
        break;
      case 'destroy':
        await repository.delete(criteria);
        break;
      case 'update':
        await repository.update(criteria, write.values);
        break;
    }
  }
};
