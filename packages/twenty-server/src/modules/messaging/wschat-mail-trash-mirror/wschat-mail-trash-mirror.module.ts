import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { MessageFolderEntity } from 'src/engine/metadata-modules/message-folder/entities/message-folder.entity';
import { provideWorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/provide-workspace-scoped-repository';
import { WorkspaceCacheModule } from 'src/engine/workspace-cache/workspace-cache.module';
import { MessagingIMAPDriverModule } from 'src/modules/messaging/message-import-manager/drivers/imap/messaging-imap-driver.module';
import { WschatMailTrashMirrorJob } from 'src/modules/messaging/wschat-mail-trash-mirror/jobs/wschat-mail-trash-mirror.job';
import { WschatMailTrashMirrorService } from 'src/modules/messaging/wschat-mail-trash-mirror/services/wschat-mail-trash-mirror.service';
import { WschatMailboxTrashScanService } from 'src/modules/messaging/wschat-mail-trash-mirror/services/wschat-mailbox-trash-scan.service';

@Module({
  imports: [
    MessagingIMAPDriverModule,
    WorkspaceCacheModule,
    TypeOrmModule.forFeature([MessageChannelEntity, MessageFolderEntity]),
  ],
  providers: [
    MyMailboxTrashService,
    WschatMailboxTrashScanService,
    WschatMailTrashMirrorService,
    WschatMailTrashMirrorJob,
    provideWorkspaceScopedRepository(MessageFolderEntity),
  ],
})
export class WschatMailTrashMirrorModule {}
