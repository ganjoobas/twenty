import { type ImapFlow } from 'imapflow';

import { getImapFolderPath } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/get-imap-folder-path.util';

export const isMailboxTrashImported = ({
  importedFolderExternalIds,
  trashPath,
  client,
}: {
  importedFolderExternalIds: string[];
  trashPath: string;
  client: Pick<ImapFlow, 'enabled'>;
}): boolean =>
  importedFolderExternalIds.some(
    (externalId) => getImapFolderPath(externalId, client) === trashPath,
  );
