import { isDefined } from 'twenty-shared/utils';

import { parseMessageId } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/parse-message-id.util';

export type WschatMailAssociationRow = {
  id: string;
  messageExternalId: string | null;
};

export type ImapUidsByFolder = Map<string, Map<number, string[]>>;

// Association ids by IMAP uid by folder path; ids whose external id is not "<folder>:<uid>" come back apart
export const groupImapUidsByFolder = (
  rows: WschatMailAssociationRow[],
): { uidsByFolder: ImapUidsByFolder; unparsedAssociationIds: string[] } => {
  const uidsByFolder: ImapUidsByFolder = new Map();
  const unparsedAssociationIds: string[] = [];

  for (const { id, messageExternalId } of rows) {
    const parsed = isDefined(messageExternalId)
      ? parseMessageId(messageExternalId)
      : null;

    if (!isDefined(parsed)) {
      unparsedAssociationIds.push(id);
      continue;
    }

    const associationIdsByUid =
      uidsByFolder.get(parsed.folder) ?? new Map<number, string[]>();

    associationIdsByUid.set(parsed.uid, [
      ...(associationIdsByUid.get(parsed.uid) ?? []),
      id,
    ]);
    uidsByFolder.set(parsed.folder, associationIdsByUid);
  }

  return { uidsByFolder, unparsedAssociationIds };
};

export const toImapUidRange = (uids: number[]): string =>
  `${Math.min(...uids)}:${Math.max(...uids)}`;
