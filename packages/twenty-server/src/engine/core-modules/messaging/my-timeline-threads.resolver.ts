import { UseFilters, UseGuards } from '@nestjs/common';
import { Args, ArgsType, Field, Int, Query } from '@nestjs/graphql';

import { IsEnum, IsOptional, Max, MaxLength, Min } from 'class-validator';

import { CoreResolver } from 'src/engine/api/graphql/graphql-config/decorators/core-resolver.decorator';
import { AuthGraphqlApiExceptionFilter } from 'src/engine/core-modules/auth/filters/auth-graphql-api-exception.filter';
import {
  TIMELINE_THREADS_MAX_PAGE_SIZE,
  TIMELINE_THREADS_SEARCH_INPUT_MAX_LENGTH,
} from 'src/engine/core-modules/messaging/constants/messaging.constants';
import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { MyMailLabelsDTO } from 'src/engine/core-modules/messaging/dtos/my-mail-labels.dto';
import { MyTimelineThreadsBox } from 'src/engine/core-modules/messaging/dtos/my-timeline-threads-box.enum';
import { MyTimelineThreadsWithTotalDTO } from 'src/engine/core-modules/messaging/dtos/my-timeline-thread.dto';
import { MyTimelineThreadsLabelService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-label.service';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { AuthUserWorkspaceId } from 'src/engine/decorators/auth/auth-user-workspace-id.decorator';
import { AuthWorkspace } from 'src/engine/decorators/auth/auth-workspace.decorator';
import { AccessPolicyGuard } from 'src/engine/guards/access-policy.guard';
import { type AccessPolicy } from 'src/engine/guards/types/access-policy.type';
import { CustomPermissionGuard } from 'src/engine/guards/custom-permission.guard';

const MY_MAIL_FOLDER_NAME_MAX_LENGTH = 255;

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

  // A Gmail category, or else a folder of the viewer's other mailboxes by its name
  @Field(() => MyMailCategory, { nullable: true })
  @IsOptional()
  @IsEnum(MyMailCategory)
  category?: MyMailCategory;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @MaxLength(MY_MAIL_FOLDER_NAME_MAX_LENGTH)
  folderName?: string;
}

// Only the person himself: keys, apps, assistants and impersonation get nothing here
const OWN_USER_SESSION_ACCESS_POLICY: AccessPolicy = {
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
};

@CoreResolver(() => MyTimelineThreadsWithTotalDTO)
@UseFilters(AuthGraphqlApiExceptionFilter)
export class MyTimelineThreadsResolver {
  constructor(
    private readonly myTimelineThreadsService: MyTimelineThreadsService,
    private readonly myTimelineThreadsLabelService: MyTimelineThreadsLabelService,
  ) {}

  @Query(() => MyTimelineThreadsWithTotalDTO)
  @UseGuards(
    AccessPolicyGuard(OWN_USER_SESSION_ACCESS_POLICY),
    CustomPermissionGuard,
  )
  async getMyTimelineThreads(
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Args()
    {
      page,
      pageSize,
      box,
      search,
      category,
      folderName,
    }: GetMyTimelineThreadsArgs,
  ): Promise<MyTimelineThreadsWithTotalDTO> {
    return this.myTimelineThreadsService.getMyTimelineThreads({
      userWorkspaceId,
      workspaceId: workspace.id,
      page,
      pageSize,
      box,
      search,
      category,
      folderName,
    });
  }

  @Query(() => MyMailLabelsDTO)
  @UseGuards(
    AccessPolicyGuard(OWN_USER_SESSION_ACCESS_POLICY),
    CustomPermissionGuard,
  )
  async getMyMailLabels(
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
  ): Promise<MyMailLabelsDTO> {
    const { messageChannelIds } =
      await this.myTimelineThreadsService.findOwnMailChannels({
        userWorkspaceId,
        workspaceId: workspace.id,
      });

    return this.myTimelineThreadsLabelService.getLabels({
      workspaceId: workspace.id,
      messageChannelIds,
    });
  }
}
