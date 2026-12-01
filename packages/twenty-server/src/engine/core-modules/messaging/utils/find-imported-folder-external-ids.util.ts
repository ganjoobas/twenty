import { MessageFolderImportPolicy } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';
import { In, type Repository } from 'typeorm';

import { type MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { type MessageFolderEntity } from 'src/engine/metadata-modules/message-folder/entities/message-folder.entity';
import { type WorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/workspace-scoped-repository';

// Folders the import reads, per IMAP mailbox: a trash among them would bring moved mail back
export const findImportedFolderExternalIds = async ({
  workspaceId,
  imapChannelIds,
  messageChannelRepository,
  messageFolderRepository,
}: {
  workspaceId: string;
  imapChannelIds: string[];
  messageChannelRepository: Repository<MessageChannelEntity>;
  messageFolderRepository: WorkspaceScopedRepository<MessageFolderEntity>;
}): Promise<Map<string, string[]>> => {
  if (imapChannelIds.length === 0) {
    return new Map();
  }

  const [channels, folders] = await Promise.all([
    messageChannelRepository.find({
      where: { workspaceId, id: In(imapChannelIds) },
      select: { id: true, messageFolderImportPolicy: true },
    }),
    messageFolderRepository.find(workspaceId, {
      where: { messageChannelId: In(imapChannelIds) },
      select: { messageChannelId: true, externalId: true, isSynced: true },
    }),
  ]);
  // As the IMAP import picks its folders: all of them, or only the selected ones
  const readsOnlySelected = new Set(
    channels
      .filter(
        ({ messageFolderImportPolicy }) =>
          messageFolderImportPolicy ===
          MessageFolderImportPolicy.SELECTED_FOLDERS,
      )
      .map(({ id }) => id),
  );
  const externalIdsByChannel = new Map<string, string[]>();

  for (const { messageChannelId, externalId, isSynced } of folders) {
    const isRead = !readsOnlySelected.has(messageChannelId) || isSynced;

    if (isDefined(externalId) && isRead) {
      externalIdsByChannel.set(messageChannelId, [
        ...(externalIdsByChannel.get(messageChannelId) ?? []),
        externalId,
      ]);
    }
  }

  return externalIdsByChannel;
};
