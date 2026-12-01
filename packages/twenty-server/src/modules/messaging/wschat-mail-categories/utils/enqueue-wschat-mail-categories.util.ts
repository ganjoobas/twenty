import { Logger } from '@nestjs/common';

import { type MessageQueueService } from 'src/engine/core-modules/message-queue/services/message-queue.service';
import {
  WSCHAT_MAIL_CATEGORIES_JOB_NAME,
  type WschatMailCategoriesJobData,
} from 'src/modules/messaging/wschat-mail-categories/constants/wschat-mail-categories-job.constant';
import {
  WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME,
  type WschatMailTrashMirrorJobData,
} from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';

const logger = new Logger('WschatMailCategories');

const WSCHAT_MAILBOX_JOBS = [
  { name: WSCHAT_MAIL_CATEGORIES_JOB_NAME, key: 'wschat-mail-categories' },
  { name: WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME, key: 'wschat-mail-trash-mirror' },
];

// Called once a mailbox finished loading: the Gmail categories and the mailbox trash mirror, two jobs so
// one failing never stops the other; each drops the mailboxes it does not serve. Never throws, so the
// mail sync that calls it cannot fail because of it
export const enqueueWschatMailCategories = async (
  messageQueueService: MessageQueueService,
  messageChannelIds: string[],
  workspaceId: string,
): Promise<void> => {
  for (const messageChannelId of messageChannelIds) {
    for (const { name, key } of WSCHAT_MAILBOX_JOBS) {
      try {
        await messageQueueService.add<
          WschatMailCategoriesJobData | WschatMailTrashMirrorJobData
        >(
          name,
          { workspaceId, messageChannelId },
          {
            // One per mailbox while it waits or runs; a sync finishing meanwhile adds nothing
            deduplication: { id: `${key}:${workspaceId}:${messageChannelId}` },
            workspaceId,
            isWorkspaceJob: true,
          },
        );
      } catch (error) {
        logger.warn(
          `Workspace ${workspaceId}, message channel ${messageChannelId}: ${name} not queued (${error?.message})`,
        );
      }
    }
  }
};
