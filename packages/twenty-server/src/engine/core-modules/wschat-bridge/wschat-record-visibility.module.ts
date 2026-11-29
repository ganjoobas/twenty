import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { KeyValuePairEntity } from 'src/engine/core-modules/key-value-pair/key-value-pair.entity';
import { WschatMemberAccessReadService } from 'src/engine/core-modules/wschat-bridge/services/wschat-member-access-read.service';
import { WschatRecordVisibilityService } from 'src/engine/core-modules/wschat-bridge/services/wschat-record-visibility.service';
import { WorkspaceCacheModule } from 'src/engine/workspace-cache/workspace-cache.module';

// Apart from WschatBridgeModule: TwentyOrmModule needs only this, to filter what an employee reads (README, "Record visibility")
@Module({
  imports: [
    TypeOrmModule.forFeature([KeyValuePairEntity]),
    WorkspaceCacheModule,
  ],
  providers: [WschatMemberAccessReadService, WschatRecordVisibilityService],
  exports: [WschatMemberAccessReadService, WschatRecordVisibilityService],
})
export class WschatRecordVisibilityModule {}
