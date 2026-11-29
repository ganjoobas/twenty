import { Module } from '@nestjs/common';

import { WschatRecordEventVisibilityService } from 'src/engine/core-modules/wschat-bridge/services/wschat-record-event-visibility.service';
import { WschatRecordVisibilityModule } from 'src/engine/core-modules/wschat-bridge/wschat-record-visibility.module';

// For SubscriptionsModule: realtime record events follow the same rule as queries (README, "Record visibility").
// WorkspaceOrmManager comes from the global TwentyOrmModule
@Module({
  imports: [WschatRecordVisibilityModule],
  providers: [WschatRecordEventVisibilityService],
  exports: [WschatRecordEventVisibilityService],
})
export class WschatRecordEventVisibilityModule {}
