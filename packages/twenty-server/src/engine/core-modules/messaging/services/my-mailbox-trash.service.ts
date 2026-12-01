import { Injectable, Logger } from '@nestjs/common';

import { isObject } from '@sniptt/guards';
import { type CopyResponseObject, type ImapFlow } from 'imapflow';
import { isDefined } from 'twenty-shared/utils';

import { MyMailThreadChangeReason } from 'src/engine/core-modules/messaging/dtos/my-mail-thread-change.dto';
import {
  isRealMessageId,
  isSameMailboxMessage,
} from 'src/engine/core-modules/messaging/utils/match-mailbox-message-id.util';
import { ImapClientProvider } from 'src/modules/messaging/message-import-manager/drivers/imap/providers/imap-client.provider';
import { normalizeImapUnicode } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/normalize-imap-unicode.util';
import { parseMessageId } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/parse-message-id.util';
import { StandardFolder } from 'src/modules/messaging/message-import-manager/drivers/types/standard-folder.type';
import { getStandardFolderByRegex } from 'src/modules/messaging/message-import-manager/drivers/utils/get-standard-folder-by-regex';

const GMAIL_EXTENSION = 'X-GM-EXT-1';

const EMAIL_ADDRESS_PATTERN = /\S+@\S+/g;

export type MailboxSession = {
  client: ImapFlow;
  isGmail: boolean;
  // Without MOVE imapflow copies and then always EXPUNGEs, without UIDPLUS that expunge hits every
  // message flagged \Deleted in the folder: nothing is moved on such a server
  canMove: boolean;
  trashPath?: string | null;
  inboxPath?: string;
};

export type MailboxSessions = {
  get: (connectedAccountId: string) => Promise<MailboxSession | null>;
  closeAll: () => Promise<void>;
};

export type MailboxMessage = { uid: number; headerMessageId: string | null };

export type FolderInspection = {
  labelsByConfirmedUid: Map<number, string[]>;
  unconfirmedUids: number[];
};

export type MoveToTrashOutcome =
  // stayedUids: still in their folder after a refused or unanswered MOVE
  | {
      kind: 'moved';
      trashUidByUid: Map<number, number | null>;
      stayedUids: number[];
    }
  // The connection broke or the state could not be read back: nothing can be said
  | { kind: 'unknown'; reason: MyMailThreadChangeReason };

export type ReturnFromTrashOutcome =
  // uid: where the message now is in its own folder, null when it could not be told
  | { kind: 'returned'; uid: number | null }
  | { kind: 'gone'; reason: MyMailThreadChangeReason }
  | { kind: 'failed'; reason: MyMailThreadChangeReason };

type MoveOutOfTrashOutcome =
  | { kind: 'moved'; uid: number | undefined }
  | { kind: 'stayed' }
  | { kind: 'unknown' };

// The mailbox side of «Почта» deletion (bridge README, "Mail"). A message is recognised only by its
// exact Message-ID and moved only with MOVE + UIDPLUS, by an exact uid list
@Injectable()
export class MyMailboxTrashService {
  private readonly logger = new Logger(MyMailboxTrashService.name);

  constructor(private readonly imapClientProvider: ImapClientProvider) {}

  // One connection per mailbox for a whole request; a mailbox that cannot connect is asked once
  createSessions(): MailboxSessions {
    const sessions = new Map<string, Promise<MailboxSession | null>>();

    return {
      get: (connectedAccountId) => {
        const existing = sessions.get(connectedAccountId);

        if (isDefined(existing)) {
          return existing;
        }

        const session = this.imapClientProvider
          .getClient(connectedAccountId)
          .then((client) => ({
            client,
            isGmail: client.capabilities.has(GMAIL_EXTENSION),
            canMove:
              client.capabilities.has('MOVE') &&
              client.capabilities.has('UIDPLUS'),
          }))
          .catch((error) => {
            this.logFailure('connect', error);

            return null;
          });

        sessions.set(connectedAccountId, session);

        return session;
      },
      closeAll: async () => {
        for (const session of sessions.values()) {
          const opened = await session;

          if (isDefined(opened)) {
            await this.imapClientProvider.closeClient(opened.client);
          }
        }
      },
    };
  }

  async getTrashPath(session: MailboxSession): Promise<string | null> {
    if (session.trashPath !== undefined) {
      return session.trashPath;
    }

    const mailboxes = await session.client.list();
    const trash =
      mailboxes.find(({ specialUse }) => specialUse === '\\Trash') ??
      mailboxes.find(
        ({ name }) => getStandardFolderByRegex(name) === StandardFolder.TRASH,
      );

    session.trashPath = isDefined(trash)
      ? normalizeImapUnicode(trash.path, session.client)
      : null;

    return session.trashPath;
  }

  // Each uid must still hold the very message the CRM knows; Gmail labels are read on the way
  async inspectFolder(
    session: MailboxSession,
    { folder, messages }: { folder: string; messages: MailboxMessage[] },
  ): Promise<FolderInspection> {
    const { client } = session;
    const labelsByConfirmedUid = new Map<number, string[]>();

    await this.withMailbox(
      client,
      normalizeImapUnicode(folder, client),
      async () => {
        for await (const fetched of client.fetch(
          messages.map(({ uid }) => uid).join(','),
          { uid: true, envelope: true, labels: session.isGmail },
          { uid: true },
        )) {
          const expected = messages.find(({ uid }) => uid === fetched.uid);

          if (
            isDefined(expected) &&
            isSameMailboxMessage({
              storedMessageId: expected.headerMessageId,
              serverMessageId: fetched.envelope?.messageId,
            })
          ) {
            labelsByConfirmedUid.set(fetched.uid, [...(fetched.labels ?? [])]);
          }
        }
      },
    ).catch((error) => {
      // A folder that no longer exists holds none of them; a broken link is not an answer
      if (!client.usable) {
        throw error;
      }
    });

    return {
      labelsByConfirmedUid,
      unconfirmedUids: messages
        .map(({ uid }) => uid)
        .filter((uid) => !labelsByConfirmedUid.has(uid)),
    };
  }

  // The newest exact match in the trash; a message without a real Message-ID is never searched for
  async findInTrash(
    session: MailboxSession,
    headerMessageId: string | null,
  ): Promise<number | null> {
    const trashPath = await this.getTrashPath(session);

    if (!isDefined(trashPath) || !isRealMessageId(headerMessageId)) {
      return null;
    }

    return this.withMailbox(session.client, trashPath, () =>
      this.findNewestExactUid(session.client, headerMessageId),
    );
  }

  async moveToTrash(
    session: MailboxSession,
    { folder, messages }: { folder: string; messages: MailboxMessage[] },
  ): Promise<MoveToTrashOutcome> {
    const { client } = session;
    const uids = messages.map(({ uid }) => uid);

    try {
      const trashPath = await this.getTrashPath(session);

      if (!session.canMove || !isDefined(trashPath)) {
        return {
          kind: 'unknown',
          reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
        };
      }

      const folderPath = normalizeImapUnicode(folder, client);
      const moved = await this.withMailbox(client, folderPath, () =>
        client
          .messageMove(uids.join(','), trashPath, { uid: true })
          .catch(() => false as const),
      );

      if (!client.usable) {
        return this.unknown(session);
      }

      const uidMap = isObject(moved)
        ? (moved as CopyResponseObject).uidMap
        : undefined;
      // A uid the answer does not map (a refused or unanswered MOVE maps none) may or may not have
      // moved: the folder says what stayed
      const unmappedUids = uids.filter((uid) => !isDefined(uidMap?.get(uid)));
      const stayed =
        unmappedUids.length > 0
          ? await this.findPresentUids(client, folderPath, unmappedUids)
          : new Set<number>();
      const trashUidByUid = new Map<number, number | null>();

      for (const { uid, headerMessageId } of messages) {
        if (stayed.has(uid)) {
          continue;
        }

        trashUidByUid.set(
          uid,
          uidMap?.get(uid) ??
            (await this.findInTrash(session, headerMessageId)),
        );
      }

      return { kind: 'moved', trashUidByUid, stayedUids: [...stayed] };
    } catch (error) {
      this.logFailure('move to trash', error);

      return this.unknown(session);
    }
  }

  async returnFromTrash(
    session: MailboxSession,
    {
      folder,
      headerMessageId,
      trashExternalId,
      labels,
    }: {
      folder: string;
      headerMessageId: string | null;
      trashExternalId: string | null;
      labels: string[];
    },
  ): Promise<ReturnFromTrashOutcome> {
    const { client } = session;

    try {
      const folderPath = normalizeImapUnicode(folder, client);
      const inTrash = session.canMove
        ? await this.locateInTrash(session, {
            trashExternalId,
            headerMessageId,
          })
        : null;

      if (!isDefined(inTrash)) {
        // Already back in its folder, maybe by an earlier attempt cut off before the labels
        const uid = isRealMessageId(headerMessageId)
          ? await this.withMailbox(client, folderPath, async () => {
              const foundUid = await this.findNewestExactUid(
                client,
                headerMessageId,
              );

              if (isDefined(foundUid) && labels.length > 0) {
                await this.restoreGmailLabels(session, foundUid, labels);
              }

              return foundUid;
            })
          : null;

        if (isDefined(uid)) {
          return { kind: 'returned', uid };
        }

        // Without MOVE the trash was not even looked at: the person takes it out in the mail app
        return {
          kind: 'gone',
          reason: session.canMove
            ? MyMailThreadChangeReason.MESSAGE_GONE_FROM_MAILBOX
            : MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
        };
      }

      const moved = await this.moveOutOfTrash(session, inTrash, folderPath);

      if (moved.kind !== 'moved') {
        return {
          kind: 'failed',
          reason:
            moved.kind === 'stayed' && client.usable
              ? MyMailThreadChangeReason.MAILBOX_MOVE_FAILED
              : MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
        };
      }

      const uid = await this.withMailbox(client, folderPath, async () => {
        const newUid =
          moved.uid ??
          (isRealMessageId(headerMessageId)
            ? await this.findNewestExactUid(client, headerMessageId)
            : null);

        if (isDefined(newUid) && labels.length > 0) {
          await this.restoreGmailLabels(session, newUid, labels);
        }

        return newUid;
      });

      return { kind: 'returned', uid };
    } catch (error) {
      this.logFailure('return from trash', error);

      return {
        kind: 'failed',
        reason: client.usable
          ? MyMailThreadChangeReason.MAILBOX_MOVE_FAILED
          : MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
      };
    }
  }

  // The recorded place first, checked against the envelope; then the exact Message-ID in the trash
  private async locateInTrash(
    session: MailboxSession,
    {
      trashExternalId,
      headerMessageId,
    }: { trashExternalId: string | null; headerMessageId: string | null },
  ): Promise<{ path: string; uid: number } | null> {
    const { client } = session;
    const recorded = isDefined(trashExternalId)
      ? parseMessageId(trashExternalId)
      : null;

    if (isDefined(recorded)) {
      const path = normalizeImapUnicode(recorded.folder, client);
      const isThere = await this.withMailbox(client, path, async () => {
        for await (const fetched of client.fetch(
          String(recorded.uid),
          { uid: true, envelope: true },
          { uid: true },
        )) {
          if (
            fetched.uid === recorded.uid &&
            isSameMailboxMessage({
              storedMessageId: headerMessageId,
              serverMessageId: fetched.envelope?.messageId,
            })
          ) {
            return true;
          }
        }

        return false;
      }).catch((error) => {
        if (!client.usable) {
          throw error;
        }

        return false;
      });

      if (isThere) {
        return { path, uid: recorded.uid };
      }
    }

    const trashPath = await this.getTrashPath(session);
    const uid = await this.findInTrash(session, headerMessageId);

    return isDefined(trashPath) && isDefined(uid)
      ? { path: trashPath, uid }
      : null;
  }

  // Gmail's own folder is "All Mail", which may refuse a move in; then the inbox, as Gmail's "Move to inbox"
  private async moveOutOfTrash(
    session: MailboxSession,
    inTrash: { path: string; uid: number },
    folderPath: string,
  ): Promise<MoveOutOfTrashOutcome> {
    const { client } = session;
    const range = String(inTrash.uid);

    return this.withMailbox(client, inTrash.path, async () => {
      const moved = await client
        .messageMove(range, folderPath, { uid: true })
        .catch(() => false as const);

      if (isObject(moved)) {
        return {
          kind: 'moved' as const,
          uid: (moved as CopyResponseObject).uidMap?.get(inTrash.uid),
        };
      }

      if (session.isGmail && client.usable) {
        const inboxPath = await this.findInboxPath(session);
        const movedToInbox =
          inboxPath === folderPath
            ? false
            : await client
                .messageMove(range, inboxPath, { uid: true })
                .catch(() => false as const);

        if (isObject(movedToInbox)) {
          return { kind: 'moved' as const, uid: undefined };
        }
      }

      if (!client.usable) {
        return { kind: 'unknown' as const };
      }

      const stayed = await this.findPresentUids(client, null, [inTrash.uid]);

      return stayed.has(inTrash.uid)
        ? { kind: 'stayed' as const }
        : { kind: 'moved' as const, uid: undefined };
    });
  }

  // Exact Message-ID among the header search's candidates (that search matches substrings); in the open mailbox
  private async findNewestExactUid(
    client: ImapFlow,
    headerMessageId: string,
  ): Promise<number | null> {
    const candidates = await client.search(
      { header: { 'Message-ID': headerMessageId.trim() } },
      { uid: true },
    );

    if (!Array.isArray(candidates)) {
      throw new Error('Header search failed');
    }

    if (candidates.length === 0) {
      return null;
    }

    const exactUids: number[] = [];

    for await (const fetched of client.fetch(
      candidates.join(','),
      { uid: true, envelope: true },
      { uid: true },
    )) {
      if (
        isSameMailboxMessage({
          storedMessageId: headerMessageId,
          serverMessageId: fetched.envelope?.messageId,
        })
      ) {
        exactUids.push(fetched.uid);
      }
    }

    return exactUids.length > 0 ? Math.max(...exactUids) : null;
  }

  // path null: the mailbox already open under the caller's lock
  private async findPresentUids(
    client: ImapFlow,
    path: string | null,
    uids: number[],
  ): Promise<Set<number>> {
    const read = async () => {
      const present = new Set<number>();

      for await (const fetched of client.fetch(
        uids.join(','),
        { uid: true },
        { uid: true },
      )) {
        present.add(fetched.uid);
      }

      return present;
    };

    return isDefined(path) ? this.withMailbox(client, path, read) : read();
  }

  // The message is back either way. One refused label (Gmail keeps some system labels to itself) fails the
  // whole STORE, so then each label is tried alone and only the refused ones are left out
  private async restoreGmailLabels(
    session: MailboxSession,
    uid: number,
    labels: string[],
  ): Promise<void> {
    if (!session.isGmail) {
      return;
    }

    const addLabels = (labelsToAdd: string[]) =>
      session.client
        .messageFlagsAdd(String(uid), labelsToAdd, {
          uid: true,
          useLabels: true,
        })
        .catch(() => false);

    if (await addLabels(labels)) {
      return;
    }

    let refusedCount = 0;

    for (const label of labels) {
      if (!(await addLabels([label]))) {
        refusedCount++;
      }
    }

    if (refusedCount > 0) {
      this.logger.warn(
        `${refusedCount} Gmail label(s) were not restored on a returned message`,
      );
    }

    // Cut off here, the labels are still to come: the link keeps them for the next attempt
    if (!session.client.usable) {
      throw new Error('Connection lost while restoring Gmail labels');
    }
  }

  private async findInboxPath(session: MailboxSession): Promise<string> {
    if (isDefined(session.inboxPath)) {
      return session.inboxPath;
    }

    const inbox = (await session.client.list()).find(
      ({ specialUse }) => specialUse === '\\Inbox',
    );

    session.inboxPath = isDefined(inbox)
      ? normalizeImapUnicode(inbox.path, session.client)
      : 'INBOX';

    return session.inboxPath;
  }

  private async withMailbox<TResult>(
    client: ImapFlow,
    path: string,
    work: () => Promise<TResult>,
  ): Promise<TResult> {
    const lock = await client.getMailboxLock(path);

    try {
      return await work();
    } finally {
      lock.release();
    }
  }

  private unknown(session: MailboxSession): MoveToTrashOutcome {
    return {
      kind: 'unknown',
      reason: session.client.usable
        ? MyMailThreadChangeReason.MAILBOX_MOVE_FAILED
        : MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
    };
  }

  private logFailure(step: string, error: unknown): void {
    const { code, name, message } = (error ?? {}) as {
      code?: string;
      name?: string;
      message?: string;
    };
    const reason = `${code ?? name ?? 'Error'}: ${String(message ?? '')}`
      .replace(EMAIL_ADDRESS_PATTERN, '<address>')
      .slice(0, 200);

    this.logger.warn(`«Почта» mailbox trash, ${step}: ${reason}`);
  }
}
