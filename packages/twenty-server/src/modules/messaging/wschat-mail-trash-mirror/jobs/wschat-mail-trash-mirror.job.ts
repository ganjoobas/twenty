import { Scope } from '@nestjs/common';

import { Process } from 'src/engine/core-modules/message-queue/decorators/process.decorator';
import { Processor } from 'src/engine/core-modules/message-queue/decorators/processor.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import {
  WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME,
  type WschatMailTrashMirrorJobData,
} from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';
import { WschatMailTrashMirrorService } from 'src/modules/messaging/wschat-mail-trash-mirror/services/wschat-mail-trash-mirror.service';

@Processor({
  queueName: MessageQueue.messagingQueue,
  scope: Scope.REQUEST,
})
export class WschatMailTrashMirrorJob {
  constructor(
    private readonly wschatMailTrashMirrorService: WschatMailTrashMirrorService,
  ) {}

  @Process(WSCHAT_MAIL_TRASH_MIRROR_JOB_NAME)
  async handle(data: WschatMailTrashMirrorJobData): Promise<void> {
    await this.wschatMailTrashMirrorService.mirror(data);
  }
}
