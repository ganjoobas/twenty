import { type ImapFlow } from 'imapflow';
import { isDefined } from 'twenty-shared/utils';

import { type MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import { isSameMailboxMessage } from 'src/engine/core-modules/messaging/utils/match-mailbox-message-id.util';
import { isImapMailboxNotFoundError } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/is-imap-mailbox-not-found-error.util';
import { normalizeImapUnicode } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/normalize-imap-unicode.util';
import { type LiveMailboxAssociation } from 'src/modules/messaging/wschat-mail-trash-mirror/utils/find-live-associations-by-header-message-id.util';

export type TrashedCandidate = {
  association: LiveMailboxAssociation;
  // Real, exactly equal to the trash message's
  headerMessageId: string;
  place: { folder: string; uid: number } | null;
  trashUid: number;
};

type FolderAnswer = 'found' | 'absent' | 'unknown';

// imapflow answers an empty fetch, or a failed search, once the link is gone: never read that as "not there"
const assertUsable = (client: ImapFlow) => {
  if (!client.usable) {
    throw new Error('Connection lost while looking through the mailbox');
  }
};

// Candidates whose exact Message-ID is in none of `searchFolderPaths` (bridge README, "Deleted in the mail
// app"). One still somewhere, or that some folder could not answer for, is left alone. Throws only when the
// connection is no longer usable
export const findGoneFromMailbox = async ({
  client,
  myMailboxTrashService,
  candidates,
  trashPath,
  searchFolderPaths,
}: {
  client: ImapFlow;
  myMailboxTrashService: Pick<MyMailboxTrashService, 'findNewestExactUid'>;
  candidates: TrashedCandidate[];
  trashPath: string;
  searchFolderPaths: string[];
}): Promise<TrashedCandidate[]> => {
  if (searchFolderPaths.length === 0) {
    return [];
  }

  const inPlace = await findInPlace(client, candidates);
  const notInPlace = candidates.filter((candidate) => !inPlace.has(candidate));

  if (notInPlace.length === 0) {
    return [];
  }

  // The candidate is in the trash: a header search that misses it there cannot be trusted elsewhere
  const trashAnswers = await lookInFolder(
    client,
    myMailboxTrashService,
    trashPath,
    notInPlace,
  );
  let open = notInPlace.filter(
    (candidate) => trashAnswers.get(candidate) === 'found',
  );

  for (const path of searchFolderPaths) {
    if (open.length === 0) {
      break;
    }

    const answers = await lookInFolder(
      client,
      myMailboxTrashService,
      path,
      open,
    );

    open = open.filter((candidate) => answers.get(candidate) === 'absent');
  }

  return open;
};

// The quick path: still at the link's own uid. A folder that does not open says nothing here
const findInPlace = async (
  client: ImapFlow,
  candidates: TrashedCandidate[],
): Promise<Set<TrashedCandidate>> => {
  const inPlace = new Set<TrashedCandidate>();
  const byFolder = new Map<string, TrashedCandidate[]>();

  for (const candidate of candidates) {
    if (isDefined(candidate.place)) {
      byFolder.set(candidate.place.folder, [
        ...(byFolder.get(candidate.place.folder) ?? []),
        candidate,
      ]);
    }
  }

  for (const [folder, folderCandidates] of byFolder) {
    let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>>;

    try {
      lock = await client.getMailboxLock(normalizeImapUnicode(folder, client));
    } catch {
      assertUsable(client);
      continue;
    }

    try {
      // A refused FETCH on a living link only leaves the quick path without an answer
      for await (const fetched of client.fetch(
        folderCandidates.map(({ place }) => place?.uid).join(','),
        { uid: true, envelope: true },
        { uid: true },
      )) {
        folderCandidates
          .filter(
            ({ place, headerMessageId }) =>
              place?.uid === fetched.uid &&
              isSameMailboxMessage({
                storedMessageId: headerMessageId,
                serverMessageId: fetched.envelope?.messageId,
              }),
          )
          .forEach((candidate) => inPlace.add(candidate));
      }
    } catch {
      // Nothing to add: the folders are asked next
    } finally {
      lock.release();
    }
    assertUsable(client);
  }

  return inPlace;
};

// "mailbox not found" holds nothing; any other refusal on a living link is no answer
const lookInFolder = async (
  client: ImapFlow,
  myMailboxTrashService: Pick<MyMailboxTrashService, 'findNewestExactUid'>,
  path: string,
  candidates: TrashedCandidate[],
): Promise<Map<TrashedCandidate, FolderAnswer>> => {
  let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>>;

  try {
    lock = await client.getMailboxLock(path);
  } catch (error) {
    assertUsable(client);

    const answer: FolderAnswer = isImapMailboxNotFoundError(error)
      ? 'absent'
      : 'unknown';

    return new Map(candidates.map((candidate) => [candidate, answer]));
  }

  try {
    const answers = new Map<TrashedCandidate, FolderAnswer>();

    for (const candidate of candidates) {
      const answer: FolderAnswer = await myMailboxTrashService
        .findNewestExactUid(client, candidate.headerMessageId)
        .then((uid): FolderAnswer => (isDefined(uid) ? 'found' : 'absent'))
        .catch((): FolderAnswer => 'unknown');

      assertUsable(client);
      answers.set(candidate, answer);
    }

    return answers;
  } finally {
    lock.release();
  }
};
