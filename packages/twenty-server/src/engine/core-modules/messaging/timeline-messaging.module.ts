import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FileUrlModule } from 'src/engine/core-modules/file/file-url/file-url.module';
import { MyMailTranslatorResolver } from 'src/engine/core-modules/messaging/my-mail-translator.resolver';
import { MyMailTrashResolver } from 'src/engine/core-modules/messaging/my-mail-trash.resolver';
import { MyTimelineThreadsResolver } from 'src/engine/core-modules/messaging/my-timeline-threads.resolver';
import { GetMessagesService } from 'src/engine/core-modules/messaging/services/get-messages.service';
import { MyMailTranslationService } from 'src/engine/core-modules/messaging/services/my-mail-translation.service';
import { MyMailThreadsDeleteService } from 'src/engine/core-modules/messaging/services/my-mail-threads-delete.service';
import { MyMailThreadsRestoreService } from 'src/engine/core-modules/messaging/services/my-mail-threads-restore.service';
import { MyMailboxThreadDeleteService } from 'src/engine/core-modules/messaging/services/my-mailbox-thread-delete.service';
import { MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import { MyTimelineThreadsLabelService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-label.service';
import { MyTimelineThreadsTrashService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-trash.service';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import { WschatTranslatorClientService } from 'src/engine/core-modules/messaging/services/wschat-translator-client.service';
import { TimelineMessagingService } from 'src/engine/core-modules/messaging/services/timeline-messaging.service';
import { TimelineMessagingResolver } from 'src/engine/core-modules/messaging/timeline-messaging.resolver';
import { RelatedPersonIdsModule } from 'src/engine/core-modules/related-person-ids/related-person-ids.module';
import { ConnectedAccountEntity } from 'src/engine/metadata-modules/connected-account/entities/connected-account.entity';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { MessageFolderEntity } from 'src/engine/metadata-modules/message-folder/entities/message-folder.entity';
import { provideWorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/provide-workspace-scoped-repository';
import { PermissionsModule } from 'src/engine/permissions/permissions.module';
import { ConnectedAccountModule } from 'src/modules/connected-account/connected-account.module';
import { TargetModule } from 'src/engine/core-modules/target/target.module';
import { WorkspaceCacheModule } from 'src/engine/workspace-cache/workspace-cache.module';
import { MessagingIMAPDriverModule } from 'src/modules/messaging/message-import-manager/drivers/imap/messaging-imap-driver.module';

@Module({
  imports: [
    FileUrlModule,
    ConnectedAccountModule,
    PermissionsModule,
    RelatedPersonIdsModule,
    TargetModule,
    WorkspaceCacheModule,
    MessagingIMAPDriverModule,
    TypeOrmModule.forFeature([
      MessageChannelEntity,
      ConnectedAccountEntity,
      MessageFolderEntity,
    ]),
  ],
  exports: [],
  providers: [
    TimelineMessagingResolver,
    TimelineMessagingService,
    GetMessagesService,
    MyTimelineThreadsResolver,
    MyTimelineThreadsService,
    MyTimelineThreadsLabelService,
    MyTimelineThreadsTrashService,
    MyMailTrashResolver,
    MyMailThreadsDeleteService,
    MyMailThreadsRestoreService,
    MyMailboxTrashService,
    MyMailboxThreadDeleteService,
    MyMailTranslatorResolver,
    MyMailTranslationService,
    WschatTranslatorClientService,
    provideWorkspaceScopedRepository(MessageFolderEntity),
  ],
})
export class TimelineMessagingModule {}
