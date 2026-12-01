import { UseFilters, UseGuards } from '@nestjs/common';
import { Args, ArgsType, Field, Int, Query } from '@nestjs/graphql';

import { IsOptional, Max, MaxLength, Min } from 'class-validator';

import { CoreResolver } from 'src/engine/api/graphql/graphql-config/decorators/core-resolver.decorator';
import { AuthGraphqlApiExceptionFilter } from 'src/engine/core-modules/auth/filters/auth-graphql-api-exception.filter';
import {
  TIMELINE_THREADS_MAX_PAGE_SIZE,
  TIMELINE_THREADS_SEARCH_INPUT_MAX_LENGTH,
} from 'src/engine/core-modules/messaging/constants/messaging.constants';
import { MyTimelineThreadsBox } from 'src/engine/core-modules/messaging/dtos/my-timeline-threads-box.enum';
import { MyTimelineThreadsWithTotalDTO } from 'src/engine/core-modules/messaging/dtos/my-timeline-thread.dto';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { AuthUserWorkspaceId } from 'src/engine/decorators/auth/auth-user-workspace-id.decorator';
import { AuthWorkspace } from 'src/engine/decorators/auth/auth-workspace.decorator';
import { AccessPolicyGuard } from 'src/engine/guards/access-policy.guard';
import { CustomPermissionGuard } from 'src/engine/guards/custom-permission.guard';

@ArgsType()
class GetMyTimelineThreadsArgs {
  @Field(() => Int)
  @Min(1)
  page: number;

  @Field(() => Int)
  @Min(1)
  @Max(TIMELINE_THREADS_MAX_PAGE_SIZE)
  pageSize: number;

  @Field(() => MyTimelineThreadsBox, {
    defaultValue: MyTimelineThreadsBox.ALL,
  })
  box: MyTimelineThreadsBox;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @MaxLength(TIMELINE_THREADS_SEARCH_INPUT_MAX_LENGTH)
  search?: string;
}

// Only the person himself: keys, apps, assistants and impersonation get nothing here
@CoreResolver(() => MyTimelineThreadsWithTotalDTO)
@UseFilters(AuthGraphqlApiExceptionFilter)
export class MyTimelineThreadsResolver {
  constructor(
    private readonly myTimelineThreadsService: MyTimelineThreadsService,
  ) {}

  @Query(() => MyTimelineThreadsWithTotalDTO)
  @UseGuards(
    AccessPolicyGuard({
      authPrincipals: {
        userSession: {
          standard: true,
          impersonated: false,
          playground: true,
          workspaceAgnostic: false,
        },
        apiKey: false,
        oauthClient: false,
        application: false,
      },
      requiredPermissionFlags: [],
    }),
    CustomPermissionGuard,
  )
  async getMyTimelineThreads(
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Args() { page, pageSize, box, search }: GetMyTimelineThreadsArgs,
  ): Promise<MyTimelineThreadsWithTotalDTO> {
    return this.myTimelineThreadsService.getMyTimelineThreads({
      userWorkspaceId,
      workspaceId: workspace.id,
      page,
      pageSize,
      box,
      search,
    });
  }
}
