import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FileUrlModule } from 'src/engine/core-modules/file/file-url/file-url.module';
import { MyTimelineThreadsResolver } from 'src/engine/core-modules/messaging/my-timeline-threads.resolver';
import { GetMessagesService } from 'src/engine/core-modules/messaging/services/get-messages.service';
import { MyTimelineThreadsLabelService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-label.service';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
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

@Module({
  imports: [
    FileUrlModule,
    ConnectedAccountModule,
    PermissionsModule,
    RelatedPersonIdsModule,
    TargetModule,
    WorkspaceCacheModule,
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
    provideWorkspaceScopedRepository(MessageFolderEntity),
  ],
})
export class TimelineMessagingModule {}
