import { UseFilters, UseGuards, UsePipes } from '@nestjs/common';
import { Args, ArgsType, Field, Mutation, Query } from '@nestjs/graphql';

import { ArrayMaxSize } from 'class-validator';
import { ConnectedAccountProvider } from 'twenty-shared/types';

import { CoreResolver } from 'src/engine/api/graphql/graphql-config/decorators/core-resolver.decorator';
import { UUIDScalarType } from 'src/engine/api/graphql/workspace-schema-builder/graphql-types/scalars';
import { AuthGraphqlApiExceptionFilter } from 'src/engine/core-modules/auth/filters/auth-graphql-api-exception.filter';
import { ResolverValidationPipe } from 'src/engine/core-modules/graphql/pipes/resolver-validation.pipe';
import { TIMELINE_THREADS_MAX_PAGE_SIZE } from 'src/engine/core-modules/messaging/constants/messaging.constants';
import { OWN_USER_SESSION_ACCESS_POLICY } from 'src/engine/core-modules/messaging/constants/own-user-session-access-policy.constant';
import { MyMailThreadChangeDTO } from 'src/engine/core-modules/messaging/dtos/my-mail-thread-change.dto';
import { MyMailTrashDTO } from 'src/engine/core-modules/messaging/dtos/my-mail-trash.dto';
import { MyMailThreadsDeleteService } from 'src/engine/core-modules/messaging/services/my-mail-threads-delete.service';
import { MyMailThreadsRestoreService } from 'src/engine/core-modules/messaging/services/my-mail-threads-restore.service';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import { isWschatMailTrashFieldsActive } from 'src/engine/core-modules/messaging/utils/is-wschat-mail-categories-field-active.util';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { AuthUserWorkspaceId } from 'src/engine/decorators/auth/auth-user-workspace-id.decorator';
import { AuthWorkspace } from 'src/engine/decorators/auth/auth-workspace.decorator';
import { AccessPolicyGuard } from 'src/engine/guards/access-policy.guard';
import { CustomPermissionGuard } from 'src/engine/guards/custom-permission.guard';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';

@ArgsType()
class RestoreMyMailThreadsArgs {
  // At most one page of the list, the most the page can ask about at once
  @Field(() => [UUIDScalarType])
  @ArrayMaxSize(TIMELINE_THREADS_MAX_PAGE_SIZE)
  messageThreadIds: string[];
}

@ArgsType()
class DeleteMyMailThreadsArgs extends RestoreMyMailThreadsArgs {
  @Field()
  alsoInMailbox: boolean;
}

// «Удалить» and «Корзина» of «Почта» (bridge README, "Mail"); only the caller's own mailboxes are touched
@CoreResolver(() => MyMailThreadChangeDTO)
@UseFilters(AuthGraphqlApiExceptionFilter)
@UsePipes(ResolverValidationPipe)
@UseGuards(
  AccessPolicyGuard(OWN_USER_SESSION_ACCESS_POLICY),
  CustomPermissionGuard,
)
export class MyMailTrashResolver {
  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly myTimelineThreadsService: MyTimelineThreadsService,
    private readonly myMailThreadsDeleteService: MyMailThreadsDeleteService,
    private readonly myMailThreadsRestoreService: MyMailThreadsRestoreService,
  ) {}

  @Query(() => MyMailTrashDTO)
  async getMyMailTrash(
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
  ): Promise<MyMailTrashDTO> {
    const [isFieldActive, { channelByMessageChannelId }] = await Promise.all([
      isWschatMailTrashFieldsActive(this.workspaceCacheService, workspace.id),
      this.myTimelineThreadsService.findOwnMailChannels({
        userWorkspaceId,
        workspaceId: workspace.id,
      }),
    ]);

    return {
      canDeleteInMailbox:
        isFieldActive &&
        [...channelByMessageChannelId.values()].some(
          ({ provider }) =>
            provider === ConnectedAccountProvider.IMAP_SMTP_CALDAV,
        ),
      retentionDays: workspace.trashRetentionDays,
    };
  }

  @Mutation(() => [MyMailThreadChangeDTO])
  async deleteMyMailThreads(
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Args() { messageThreadIds, alsoInMailbox }: DeleteMyMailThreadsArgs,
  ): Promise<MyMailThreadChangeDTO[]> {
    return this.myMailThreadsDeleteService.deleteThreads({
      userWorkspaceId,
      workspaceId: workspace.id,
      messageThreadIds,
      alsoInMailbox,
    });
  }

  @Mutation(() => [MyMailThreadChangeDTO])
  async restoreMyMailThreads(
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Args() { messageThreadIds }: RestoreMyMailThreadsArgs,
  ): Promise<MyMailThreadChangeDTO[]> {
    return this.myMailThreadsRestoreService.restoreThreads({
      userWorkspaceId,
      workspaceId: workspace.id,
      messageThreadIds,
    });
  }
}
