import { Injectable, Logger } from '@nestjs/common';

import { isNonEmptyString } from '@sniptt/guards';
import { isDefined } from 'twenty-shared/utils';

import { InjectCacheStorage } from 'src/engine/core-modules/cache-storage/decorators/cache-storage.decorator';
import { CacheStorageService } from 'src/engine/core-modules/cache-storage/services/cache-storage.service';
import { CacheStorageNamespace } from 'src/engine/core-modules/cache-storage/types/cache-storage-namespace.enum';
import { UserInputError } from 'src/engine/core-modules/graphql/utils/graphql-errors.util';
import {
  MY_MAIL_TRANSLATION_CONCURRENCY,
  MY_MAIL_TRANSLATION_DEADLINE_MS,
  MY_MAIL_TRANSLATION_DEADLINE_PHRASE,
  MY_MAIL_TRANSLATION_INPUT_MAX_LENGTH,
  MY_MAIL_TRANSLATION_PART_MAX_LENGTH,
  MY_MAIL_TRANSLATION_RAW_INPUT_MAX_LENGTH,
  MY_MAIL_TRANSLATION_SUBJECT_MAX_LENGTH,
  MY_MAIL_TRANSLATION_TTL_MS,
  MY_MAIL_TRANSLATOR_REFUSED_SUBCODE,
  MY_MAIL_TRANSLATOR_SETTINGS_TTL_MS,
} from 'src/engine/core-modules/messaging/constants/my-mail-translator.constants';
import {
  type MyMailTranslationDTO,
  type MyMailTranslatorDTO,
} from 'src/engine/core-modules/messaging/dtos/my-mail-translator.dto';
import { MyTimelineThreadsService } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import {
  type WschatTranslatorCaller,
  WschatTranslatorClientService,
  WschatTranslatorRefusal,
} from 'src/engine/core-modules/messaging/services/wschat-translator-client.service';
import { cleanTextForTranslation } from 'src/engine/core-modules/messaging/utils/clean-text-for-translation.util';
import { findOwnMessage } from 'src/engine/core-modules/messaging/utils/find-own-message.util';
import {
  takeTextBeginning,
  truncateTextForTranslation,
} from 'src/engine/core-modules/messaging/utils/split-text-for-translation.util';
import {
  TranslationDeadlineExceeded,
  translateTexts,
} from 'src/engine/core-modules/messaging/utils/translate-long-text.util';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

export type MyMailTranslatorCaller = WschatTranslatorCaller & {
  userWorkspaceId: string;
};

const DISABLED_TRANSLATOR: MyMailTranslatorDTO = {
  enabled: false,
  reason: null,
  viewerLanguage: null,
  suggestedLanguages: [],
  languages: [],
};

// The translator of «Почта» (bridge README, "Mail translator"): WSChat translates and bills, the CRM
// only cuts long mail into parts and keeps finished translations of own messages in the app cache
@Injectable()
export class MyMailTranslationService {
  private readonly logger = new Logger(MyMailTranslationService.name);

  constructor(
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    private readonly myTimelineThreadsService: MyTimelineThreadsService,
    private readonly wschatTranslatorClient: WschatTranslatorClientService,
    @InjectCacheStorage(CacheStorageNamespace.ModuleMessaging)
    private readonly cacheStorage: CacheStorageService,
  ) {}

  async getTranslator(
    caller: MyMailTranslatorCaller,
  ): Promise<MyMailTranslatorDTO> {
    const cacheKey = `wschat-mail-translator:${caller.workspaceId}:${caller.userWorkspaceId}`;
    const cached = await this.cacheStorage.get<MyMailTranslatorDTO>(cacheKey);

    if (isDefined(cached)) {
      return cached;
    }

    const settings = await this.wschatTranslatorClient.getSettings(caller);
    const translator: MyMailTranslatorDTO = isDefined(settings)
      ? {
          enabled: settings.enabled,
          reason: settings.reason,
          viewerLanguage: settings.viewerLanguage,
          suggestedLanguages: settings.clientLanguages.filter(
            (code) => code !== settings.viewerLanguage,
          ),
          languages: settings.catalog,
        }
      : DISABLED_TRANSLATOR;

    await this.cacheStorage.set(
      cacheKey,
      translator,
      MY_MAIL_TRANSLATOR_SETTINGS_TTL_MS,
    );

    return translator;
  }

  // null: not one of the caller's own messages, or `onlyStored` and nothing stored
  async translateMessage(
    caller: MyMailTranslatorCaller,
    {
      messageId,
      to,
      onlyStored,
    }: { messageId: string; to: string; onlyStored: boolean },
  ): Promise<MyMailTranslationDTO | null> {
    const message = await this.findOwnMessage(caller, messageId);

    if (!isDefined(message)) {
      return null;
    }

    const cacheKey = `wschat-mail-translation:${caller.workspaceId}:${messageId}:${to}`;
    const stored = await this.cacheStorage.get<MyMailTranslationDTO>(cacheKey);

    if (isDefined(stored) || onlyStored) {
      return stored ?? null;
    }

    // The same limit as a draft's subject (my-mail-translator.resolver.ts)
    const { translation, isSent } = await this.translateWithReport(caller, {
      text: message.text ?? '',
      subject: takeTextBeginning(
        message.subject ?? '',
        MY_MAIL_TRANSLATION_SUBJECT_MAX_LENGTH,
      ),
      to,
    });

    // Nothing went to WSChat (no letters at all): nothing worth keeping
    if (isSent) {
      await this.cacheStorage.set(
        cacheKey,
        translation,
        MY_MAIL_TRANSLATION_TTL_MS,
      );
    }

    return translation;
  }

  async translate(
    caller: WschatTranslatorCaller,
    input: { text: string; subject: string | null; to: string },
  ): Promise<MyMailTranslationDTO> {
    return (await this.translateWithReport(caller, input)).translation;
  }

  private async translateWithReport(
    caller: WschatTranslatorCaller,
    {
      text: wholeText,
      subject,
      to,
    }: { text: string; subject: string | null; to: string },
  ): Promise<{ translation: MyMailTranslationDTO; isSent: boolean }> {
    // Cut first: cleaning a mail of any size would take as long as the mail is big
    const isRawTextCut =
      wholeText.length > MY_MAIL_TRANSLATION_RAW_INPUT_MAX_LENGTH;
    const { text, truncated } = truncateTextForTranslation(
      cleanTextForTranslation(
        takeTextBeginning(wholeText, MY_MAIL_TRANSLATION_RAW_INPUT_MAX_LENGTH),
      ),
      MY_MAIL_TRANSLATION_INPUT_MAX_LENGTH,
    );
    const cleanSubject = cleanTextForTranslation(
      takeTextBeginning(
        subject ?? '',
        MY_MAIL_TRANSLATION_RAW_INPUT_MAX_LENGTH,
      ),
    );

    try {
      const [textTranslation, subjectTranslation] = await translateTexts({
        texts: isNonEmptyString(cleanSubject) ? [text, cleanSubject] : [text],
        translatePart: (part, signal) =>
          this.wschatTranslatorClient.translate(
            caller,
            { text: part, to },
            signal,
          ),
        maxPartLength: MY_MAIL_TRANSLATION_PART_MAX_LENGTH,
        concurrency: MY_MAIL_TRANSLATION_CONCURRENCY,
        deadlineMs: MY_MAIL_TRANSLATION_DEADLINE_MS,
      });
      const isSubjectSame = subjectTranslation?.same ?? true;
      const isSent =
        textTranslation.isSent || (subjectTranslation?.isSent ?? false);
      const language =
        textTranslation.language ?? subjectTranslation?.language ?? null;

      // Only what was translated is returned (and kept); the page has the original
      return {
        isSent,
        translation: {
          language,
          to,
          text: textTranslation.same ? null : textTranslation.text,
          subject:
            isSubjectSame || !isDefined(subjectTranslation)
              ? null
              : subjectTranslation.text,
          truncated: (truncated || isRawTextCut) && !textTranslation.same,
          same: textTranslation.same && isSubjectSame,
        },
      };
    } catch (error) {
      if (error instanceof WschatTranslatorRefusal) {
        throw new UserInputError(error.phrase, {
          subCode: MY_MAIL_TRANSLATOR_REFUSED_SUBCODE,
          isExpected: true,
        });
      }

      if (error instanceof TranslationDeadlineExceeded) {
        throw new UserInputError(MY_MAIL_TRANSLATION_DEADLINE_PHRASE, {
          subCode: MY_MAIL_TRANSLATOR_REFUSED_SUBCODE,
          isExpected: true,
        });
      }

      // Never the text: only what failed, by name
      this.logger.warn(
        `«Почта» translation of ${text.length} characters failed: ${error?.name ?? 'Error'}`,
      );
      throw error;
    }
  }

  private async findOwnMessage(
    { userWorkspaceId, workspaceId }: MyMailTranslatorCaller,
    messageId: string,
  ) {
    const { messageChannelIds } =
      await this.myTimelineThreadsService.findOwnMailChannels({
        userWorkspaceId,
        workspaceId,
      });

    if (messageChannelIds.length === 0) {
      return null;
    }

    return this.workspaceOrmManager.executeInWorkspaceContext(
      () =>
        findOwnMessage(
          this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
            'messageChannelMessageAssociation',
          ),
          { messageId, messageChannelIds },
        ),
      buildSystemAuthContext(workspaceId),
    );
  }
}
