import { type ImapFlow } from 'imapflow';

import { normalizeImapUnicode } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/normalize-imap-unicode.util';
import { StandardFolder } from 'src/modules/messaging/message-import-manager/drivers/types/standard-folder.type';
import { getStandardFolderByRegex } from 'src/modules/messaging/message-import-manager/drivers/utils/get-standard-folder-by-regex';

// Where a living copy of a message could be: everywhere in the mailbox but its trash and spam, asked of the
// server (a folder the import does not read still holds the message). Gmail's "All Mail" holds exactly that
export const listMailboxSearchFolders = async (
  client: ImapFlow,
  trashPath: string,
): Promise<string[]> => {
  const selectable = (await client.list()).filter(
    ({ flags }) =>
      ![...(flags ?? [])].some((flag) => flag.toLowerCase() === '\\noselect'),
  );
  const allMail = selectable.find(({ specialUse }) => specialUse === '\\All');

  if (allMail !== undefined) {
    return [normalizeImapUnicode(allMail.path, client)];
  }

  return selectable
    .filter(
      ({ specialUse, name }) =>
        specialUse !== '\\Junk' &&
        getStandardFolderByRegex(name) !== StandardFolder.JUNK,
    )
    .map(({ path }) => normalizeImapUnicode(path, client))
    .filter((path) => path !== trashPath);
};
