import { Injectable, Logger } from '@nestjs/common';

import { type ImapFlow } from 'imapflow';

import { TwentyConfigService } from 'src/engine/core-modules/twenty-config/twenty-config.service';
import {
  MessageImportDriverException,
  MessageImportDriverExceptionCode,
} from 'src/modules/messaging/message-import-manager/drivers/exceptions/message-import-driver.exception';
import { type MailboxState } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/extract-mailbox-state.util';
import { type ImapSyncCursor } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/parse-sync-cursor.util';
import { getImapFirstSyncSinceDate } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/get-imap-first-sync-since-date.util';

type SyncResult = {
  messageUids: number[];
  // Set when the first-import cut-off applied: the cursor must pass every UID the cut-off skipped
  cursorFloorUid?: number;
};

@Injectable()
export class ImapSyncService {
  private readonly logger = new Logger(ImapSyncService.name);

  constructor(private readonly twentyConfigService: TwentyConfigService) {}

  async syncFolder(
    client: ImapFlow,
    folderPath: string,
    previousCursor: ImapSyncCursor | null,
    mailboxState: MailboxState,
  ): Promise<SyncResult> {
    this.validateUidValidity(previousCursor, mailboxState, folderPath);

    const since =
      (previousCursor?.highestUid ?? 0) === 0
        ? getImapFirstSyncSinceDate(
            this.twentyConfigService.get('MESSAGING_IMAP_IMPORT_SINCE_DAYS'),
          )
        : undefined;
    const messageUids = await this.fetchNewMessageUids(
      client,
      previousCursor,
      mailboxState,
      since,
    );

    return since
      ? { messageUids, cursorFloorUid: mailboxState.maxUid }
      : { messageUids };
  }

  private validateUidValidity(
    previousCursor: ImapSyncCursor | null,
    mailboxState: MailboxState,
    folderPath: string,
  ): void {
    const previousUidValidity = previousCursor?.uidValidity ?? 0;
    const { uidValidity } = mailboxState;

    if (previousUidValidity !== 0 && previousUidValidity !== uidValidity) {
      this.logger.warn(
        `UID validity changed from ${previousUidValidity} to ${uidValidity} in ${folderPath}. Full resync required.`,
      );

      throw new MessageImportDriverException(
        `IMAP UID validity changed for folder ${folderPath}`,
        MessageImportDriverExceptionCode.SYNC_CURSOR_ERROR,
      );
    }
  }

  private async fetchNewMessageUids(
    client: ImapFlow,
    previousCursor: ImapSyncCursor | null,
    mailboxState: MailboxState,
    since: Date | undefined,
  ): Promise<number[]> {
    const lastSyncedUid = previousCursor?.highestUid ?? 0;
    const { maxUid } = mailboxState;

    if (lastSyncedUid >= maxUid) {
      return [];
    }

    const uidRange = `${lastSyncedUid + 1}:${maxUid}`;
    const uids = await client.search(
      { uid: uidRange, ...(since ? { since } : {}) },
      { uid: true },
    );

    if (!Array.isArray(uids)) {
      return [];
    }

    return uids;
  }
}
