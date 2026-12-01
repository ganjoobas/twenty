import { Logger } from '@nestjs/common';

import { type MessageQueueService } from 'src/engine/core-modules/message-queue/services/message-queue.service';
import {
  WSCHAT_MAIL_CATEGORIES_JOB_NAME,
  type WschatMailCategoriesJobData,
} from 'src/modules/messaging/wschat-mail-categories/constants/wschat-mail-categories-job.constant';

const logger = new Logger('WschatMailCategories');

// Called once a mailbox finished loading; the job itself drops whatever is not Gmail over IMAP.
// Never throws, so the mail sync that calls it cannot fail because of it
export const enqueueWschatMailCategories = async (
  messageQueueService: MessageQueueService,
  messageChannelIds: string[],
  workspaceId: string,
): Promise<void> => {
  for (const messageChannelId of messageChannelIds) {
    try {
      await messageQueueService.add<WschatMailCategoriesJobData>(
        WSCHAT_MAIL_CATEGORIES_JOB_NAME,
        { workspaceId, messageChannelId },
        {
          // One per mailbox while it waits or runs; a sync finishing meanwhile adds nothing
          deduplication: {
            id: `wschat-mail-categories:${workspaceId}:${messageChannelId}`,
          },
          workspaceId,
          isWorkspaceJob: true,
        },
      );
    } catch (error) {
      logger.warn(
        `Workspace ${workspaceId}, message channel ${messageChannelId}: Gmail categories not queued (${error?.message})`,
      );
    }
  }
};
