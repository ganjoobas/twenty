import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { WorkspaceCacheModule } from 'src/engine/workspace-cache/workspace-cache.module';
import { MessagingIMAPDriverModule } from 'src/modules/messaging/message-import-manager/drivers/imap/messaging-imap-driver.module';
import { WschatMailCategoriesJob } from 'src/modules/messaging/wschat-mail-categories/jobs/wschat-mail-categories.job';
import { WschatMailCategoriesService } from 'src/modules/messaging/wschat-mail-categories/services/wschat-mail-categories.service';
import { WschatMailTrashMirrorModule } from 'src/modules/messaging/wschat-mail-trash-mirror/wschat-mail-trash-mirror.module';

@Module({
  imports: [
    MessagingIMAPDriverModule,
    WorkspaceCacheModule,
    // Queued by the same call after a sync (enqueue-wschat-mail-categories.util.ts)
    WschatMailTrashMirrorModule,
    TypeOrmModule.forFeature([MessageChannelEntity]),
  ],
  providers: [WschatMailCategoriesService, WschatMailCategoriesJob],
})
export class WschatMailCategoriesModule {}
