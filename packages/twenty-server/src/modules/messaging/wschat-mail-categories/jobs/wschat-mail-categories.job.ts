import { Scope } from '@nestjs/common';

import { Process } from 'src/engine/core-modules/message-queue/decorators/process.decorator';
import { Processor } from 'src/engine/core-modules/message-queue/decorators/processor.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import {
  WSCHAT_MAIL_CATEGORIES_JOB_NAME,
  type WschatMailCategoriesJobData,
} from 'src/modules/messaging/wschat-mail-categories/constants/wschat-mail-categories-job.constant';
import { WschatMailCategoriesService } from 'src/modules/messaging/wschat-mail-categories/services/wschat-mail-categories.service';

@Processor({
  queueName: MessageQueue.messagingQueue,
  scope: Scope.REQUEST,
})
export class WschatMailCategoriesJob {
  constructor(
    private readonly wschatMailCategoriesService: WschatMailCategoriesService,
  ) {}

  @Process(WSCHAT_MAIL_CATEGORIES_JOB_NAME)
  async handle(data: WschatMailCategoriesJobData): Promise<void> {
    await this.wschatMailCategoriesService.assignCategories(data);
  }
}
