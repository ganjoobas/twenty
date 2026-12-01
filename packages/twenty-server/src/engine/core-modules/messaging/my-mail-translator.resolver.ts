import { UseFilters, UseGuards, UsePipes } from '@nestjs/common';
import { Args, ArgsType, Field, Mutation, Query } from '@nestjs/graphql';

import { IsOptional, Matches, MaxLength } from 'class-validator';

import { CoreResolver } from 'src/engine/api/graphql/graphql-config/decorators/core-resolver.decorator';
import { UUIDScalarType } from 'src/engine/api/graphql/workspace-schema-builder/graphql-types/scalars';
import { AuthGraphqlApiExceptionFilter } from 'src/engine/core-modules/auth/filters/auth-graphql-api-exception.filter';
import { ResolverValidationPipe } from 'src/engine/core-modules/graphql/pipes/resolver-validation.pipe';
import { type AuthContextUser } from 'src/engine/core-modules/auth/types/auth-context.type';
import {
  MY_MAIL_TRANSLATION_DRAFT_MAX_LENGTH,
  MY_MAIL_TRANSLATION_SUBJECT_MAX_LENGTH,
} from 'src/engine/core-modules/messaging/constants/my-mail-translator.constants';
import { OWN_USER_SESSION_ACCESS_POLICY } from 'src/engine/core-modules/messaging/constants/own-user-session-access-policy.constant';
import {
  MyMailTranslationDTO,
  MyMailTranslatorDTO,
} from 'src/engine/core-modules/messaging/dtos/my-mail-translator.dto';
import {
  MyMailTranslationService,
  type MyMailTranslatorCaller,
} from 'src/engine/core-modules/messaging/services/my-mail-translation.service';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { AuthUser } from 'src/engine/decorators/auth/auth-user.decorator';
import { AuthUserWorkspaceId } from 'src/engine/decorators/auth/auth-user-workspace-id.decorator';
import { AuthWorkspace } from 'src/engine/decorators/auth/auth-workspace.decorator';
import { AccessPolicyGuard } from 'src/engine/guards/access-policy.guard';
import { CustomPermissionGuard } from 'src/engine/guards/custom-permission.guard';

// WSChat's codes are two letters; the code also goes into a cache key
const LANGUAGE_CODE_PATTERN = /^[a-z]{2}$/;

@ArgsType()
export class TranslateMyMailMessageArgs {
  @Field(() => UUIDScalarType)
  messageId: string;

  @Field()
  @Matches(LANGUAGE_CODE_PATTERN)
  to: string;

  @Field({ nullable: true })
  @IsOptional()
  onlyStored?: boolean;
}

@ArgsType()
export class TranslateMyMailDraftArgs {
  // Far above the translated ceiling; only keeps a runaway body out
  @Field()
  @MaxLength(MY_MAIL_TRANSLATION_DRAFT_MAX_LENGTH)
  text: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @MaxLength(MY_MAIL_TRANSLATION_SUBJECT_MAX_LENGTH)
  subject?: string | null;

  @Field()
  @Matches(LANGUAGE_CODE_PATTERN)
  to: string;
}

// The translator of «Почта» (bridge README, "Mail translator"); own mail and own session only
@CoreResolver(() => MyMailTranslationDTO)
@UseFilters(AuthGraphqlApiExceptionFilter)
@UsePipes(ResolverValidationPipe)
@UseGuards(
  AccessPolicyGuard(OWN_USER_SESSION_ACCESS_POLICY),
  CustomPermissionGuard,
)
export class MyMailTranslatorResolver {
  constructor(
    private readonly myMailTranslationService: MyMailTranslationService,
  ) {}

  @Query(() => MyMailTranslatorDTO)
  async getMyMailTranslator(
    @AuthUser() user: AuthContextUser,
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
  ): Promise<MyMailTranslatorDTO> {
    return this.myMailTranslationService.getTranslator(
      buildCaller(user, userWorkspaceId, workspace),
    );
  }

  @Mutation(() => MyMailTranslationDTO, { nullable: true })
  async translateMyMailMessage(
    @AuthUser() user: AuthContextUser,
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Args() { messageId, to, onlyStored }: TranslateMyMailMessageArgs,
  ): Promise<MyMailTranslationDTO | null> {
    return this.myMailTranslationService.translateMessage(
      buildCaller(user, userWorkspaceId, workspace),
      { messageId, to, onlyStored: onlyStored === true },
    );
  }

  @Mutation(() => MyMailTranslationDTO)
  async translateMyMailDraft(
    @AuthUser() user: AuthContextUser,
    @AuthUserWorkspaceId() userWorkspaceId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Args() { text, subject, to }: TranslateMyMailDraftArgs,
  ): Promise<MyMailTranslationDTO> {
    return this.myMailTranslationService.translate(
      buildCaller(user, userWorkspaceId, workspace),
      { text, subject: subject ?? null, to },
    );
  }
}

const buildCaller = (
  user: AuthContextUser,
  userWorkspaceId: string,
  workspace: WorkspaceEntity,
): MyMailTranslatorCaller => ({
  workspaceId: workspace.id,
  userWorkspaceId,
  memberEmail: user.email,
});
