import { type Logger } from '@nestjs/common';

import { isNonEmptyString } from '@sniptt/guards';
import { type ImapFlow } from 'imapflow';
import { isDefined } from 'twenty-shared/utils';

import { type MessageFolder } from 'src/modules/messaging/message-folder-manager/interfaces/message-folder-driver.interface';
import { getImapFolderPath } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/get-imap-folder-path.util';
import { normalizeImapUnicode } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/normalize-imap-unicode.util';

// Gmail shows one message in INBOX, All Mail, Important… and one list fetch cannot tell them apart
// (182 records for 83 messages), so on Gmail only "All Mail" (\All) is read, if the import policy
// already reads it. Only when that cannot turn the fetch into a full sync, which deletes what the
// other folders imported: All Mail has a cursor, or no folder of the mailbox has one. Other servers: unchanged
export const keepGmailAllMailFolder = async <
  TFolder extends Pick<MessageFolder, 'externalId' | 'syncCursor'>,
>({
  client,
  folders,
  mailboxFolders,
  logger,
  connectedAccountId,
}: {
  client: Pick<ImapFlow, 'capabilities' | 'list' | 'enabled'>;
  folders: TFolder[];
  mailboxFolders: TFolder[];
  logger: Pick<Logger, 'warn'>;
  connectedAccountId: string;
}): Promise<TFolder[]> => {
  if (!client.capabilities.has('X-GM-EXT-1')) {
    return folders;
  }

  let allMailPath: string | null;

  try {
    const allMailMailbox = (await client.list()).find(
      ({ specialUse }) => specialUse === '\\All',
    );
    allMailPath = isDefined(allMailMailbox)
      ? normalizeImapUnicode(allMailMailbox.path, client)
      : null;
  } catch (error) {
    logger.warn(
      `Connected account ${connectedAccountId}: Gmail folder list failed (${error?.message})`,
    );

    return folders;
  }

  if (!isDefined(allMailPath)) {
    logger.warn(
      `Connected account ${connectedAccountId}: Gmail without an "All Mail" folder, every folder is read and a message may be saved more than once`,
    );

    return folders;
  }

  const allMailFolder = folders.find(
    ({ externalId }) => getImapFolderPath(externalId, client) === allMailPath,
  );

  // The person left All Mail out of the folders to import
  if (!isDefined(allMailFolder)) {
    return folders;
  }

  const hasCursor = ({ syncCursor }: TFolder) => isNonEmptyString(syncCursor);

  if (hasCursor(allMailFolder) || !mailboxFolders.some(hasCursor)) {
    return [allMailFolder];
  }

  logger.warn(
    `Connected account ${connectedAccountId}: Gmail "All Mail" is not synced yet while other folders are, every folder is read until it is`,
  );

  return folders;
};
