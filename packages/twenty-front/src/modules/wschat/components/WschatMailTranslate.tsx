import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';
import { isDefined } from 'twenty-shared/utils';
import { LightIconButton } from 'twenty-ui/components/input';
import { IconChevronDown, IconLanguage } from 'twenty-ui/icon';
import { Button } from 'twenty-ui/primitives/input';
import { themeCssVariables } from 'twenty-ui/theme';

import { EmailThreadMessageBody } from '@/activities/emails/components/EmailThreadMessageBody';
import { type EmailThreadMessageWithSender } from '@/activities/emails/types/EmailThreadMessageWithSender';
import { useAtomFamilyState } from '@/ui/utilities/state/jotai/hooks/useAtomFamilyState';
import { useSetAtomFamilyState } from '@/ui/utilities/state/jotai/hooks/useSetAtomFamilyState';
import { WSCHAT_MAIL_DRAFT_SUBJECT_MAX_LENGTH } from '@/wschat/constants/WschatMailDraftSubjectMaxLength';
import { WSCHAT_MAIL_DRAFT_TEXT_MAX_LENGTH } from '@/wschat/constants/WschatMailDraftTextMaxLength';
import { WschatMailTranslateLanguageMenu } from '@/wschat/components/WschatMailTranslateLanguageMenu';
import { useWschatMailTranslationFailureText } from '@/wschat/hooks/useWschatMailTranslationFailureText';
import { useWschatMailTranslationRequests } from '@/wschat/hooks/useWschatMailTranslationRequests';
import { useWschatMailTranslator } from '@/wschat/hooks/useWschatMailTranslator';
import { wschatMailSourceLanguageFamilyState } from '@/wschat/states/wschatMailSourceLanguageFamilyState';
import { wschatMailTranslationFamilyState } from '@/wschat/states/wschatMailTranslationFamilyState';
import { type WschatMailTranslation } from '@/wschat/types/WschatMailTranslator';
import { getWschatMailTranslationFailure } from '@/wschat/utils/getWschatMailTranslationFailure';
import { shouldOfferWschatMailTranslation } from '@/wschat/utils/shouldOfferWschatMailTranslation';
import {
  forgetWschatMailTranslatedMessage,
  getWschatMailTranslatedLanguage,
  rememberWschatMailTranslatedMessage,
} from '@/wschat/utils/wschatMailTranslatedMessages';

const StyledPanel = styled.div`
  align-items: center;
  color: ${themeCssVariables.font.color.secondary};
  display: flex;
  flex-wrap: wrap;
  font-size: ${themeCssVariables.font.size.sm};
  gap: ${themeCssVariables.spacing[1]};
  margin-bottom: ${themeCssVariables.spacing[2]};
`;

const StyledQuiet = styled.span`
  color: ${themeCssVariables.font.color.tertiary};
`;

const StyledLine = styled.div<{ isFailure?: boolean }>`
  color: ${({ isFailure }) =>
    isFailure
      ? themeCssVariables.color.red
      : themeCssVariables.font.color.tertiary};
  font-size: ${themeCssVariables.font.size.sm};
  margin-bottom: ${themeCssVariables.spacing[2]};
`;

type WschatMailTranslateProps = {
  message: EmailThreadMessageWithSender;
};

// The open message's body with «Перевести» over it (bridge README, "Mail translator")
export const WschatMailTranslate = ({ message }: WschatMailTranslateProps) => {
  const { t } = useLingui();
  const { translator, getLanguageName } = useWschatMailTranslator();
  const { translateMessage, translateDraft } =
    useWschatMailTranslationRequests();
  const getFailureText = useWschatMailTranslationFailureText();
  const [{ translation, isPending, hasAskedForStored }, setMessageTranslation] =
    useAtomFamilyState(wschatMailTranslationFamilyState, message.id);
  const setWschatMailSourceLanguage = useSetAtomFamilyState(
    wschatMailSourceLanguageFamilyState,
    message.messageThread?.id ?? message.messageThreadId ?? '',
  );
  const [isShowingOriginal, setIsShowingOriginal] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const text = message.text ?? '';
  const { viewerLanguage } = translator;

  const rememberSourceLanguage = (result: WschatMailTranslation) => {
    if (isDefined(result.language)) {
      setWschatMailSourceLanguage(result.language);
    }
  };

  // Only a message translated before asks for its stored translation; others cost no request
  useEffect(() => {
    const storedLanguage = getWschatMailTranslatedLanguage(message.id);

    if (
      hasAskedForStored ||
      !translator.enabled ||
      isDefined(translation) ||
      !isDefined(storedLanguage)
    ) {
      return;
    }

    setMessageTranslation((current) => ({
      ...current,
      hasAskedForStored: true,
    }));
    translateMessage({
      messageId: message.id,
      to: storedLanguage,
      onlyStored: true,
    })
      .then((result) => {
        if (!isDefined(result)) {
          forgetWschatMailTranslatedMessage(message.id, storedLanguage);

          return;
        }

        // The person's own choice, made while this was on its way, wins
        setMessageTranslation((current) =>
          isDefined(current.translation) || current.isPending
            ? current
            : { ...current, translation: result },
        );
        rememberSourceLanguage(result);
      })
      .catch(() => undefined);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, translator.enabled, hasAskedForStored]);

  const handleTranslate = async (to: string) => {
    if (isPending) {
      return;
    }

    setMessageTranslation((current) => ({ ...current, isPending: true }));
    setFailure(null);

    try {
      const result = await translateMessage({
        messageId: message.id,
        to,
        onlyStored: false,
      });

      // null: not in the viewer's own mailboxes (a colleague's shared mail); the text shown to
      // him is translated like a draft, kept for the tab only
      const translated =
        result ??
        (await translateDraft({
          text: text.slice(0, WSCHAT_MAIL_DRAFT_TEXT_MAX_LENGTH),
          subject:
            message.subject?.slice(0, WSCHAT_MAIL_DRAFT_SUBJECT_MAX_LENGTH) ||
            null,
          to,
        }));

      if (!isDefined(translated)) {
        setFailure(getFailureText({ kind: 'failed' }));

        return;
      }

      setMessageTranslation((current) => ({
        ...current,
        translation: translated,
        isPending: false,
      }));
      setIsShowingOriginal(false);
      rememberSourceLanguage(translated);

      if (isDefined(result)) {
        rememberWschatMailTranslatedMessage(message.id, to);
      }
    } catch (error) {
      setFailure(getFailureText(getWschatMailTranslationFailure(error)));
    } finally {
      setMessageTranslation((current) => ({ ...current, isPending: false }));
    }
  };

  const isOffered =
    translator.enabled &&
    isDefined(viewerLanguage) &&
    (isDefined(translation) ||
      shouldOfferWschatMailTranslation(text, viewerLanguage));

  const isTranslationShown =
    isDefined(translation) && !translation.same && !isShowingOriginal;

  const translatedSubject =
    isDefined(translation?.subject) && translation.subject !== message.subject
      ? translation.subject
      : null;

  const subjectLabel = t({ message: 'Subject', context: 'wschat.mail' });

  const body =
    isTranslationShown && isDefined(translation)
      ? isDefined(translatedSubject)
        ? `${subjectLabel}: ${translatedSubject}\n\n${translation.text ?? text}`
        : (translation.text ?? text)
      : text;

  const otherLanguageMenu = translator.languages.length > 0 && (
    <WschatMailTranslateLanguageMenu
      dropdownId={`wschat-mail-translate-${message.id}`}
      languages={translator.languages}
      selectedCode={translation?.to}
      disabled={isPending}
      onSelect={handleTranslate}
      clickableComponent={
        <LightIconButton
          size="sm"
          emphasis="subtle"
          disabled={isPending}
          aria-label={t({ message: 'Other language', context: 'wschat.mail' })}
        >
          <IconChevronDown />
        </LightIconButton>
      }
    />
  );

  const renderPanel = () => {
    if (isPending) {
      return (
        <StyledQuiet>
          {t({ message: 'Translating…', context: 'wschat.mail' })}
        </StyledQuiet>
      );
    }

    if (isDefined(translation) && translation.same) {
      const language = getLanguageName(translation.to);

      return (
        <>
          <StyledQuiet>
            {t({
              message: `This message is already in this language (${language}).`,
              context: 'wschat.mail',
            })}
          </StyledQuiet>
          {otherLanguageMenu}
        </>
      );
    }

    if (isDefined(translation)) {
      const language = getLanguageName(translation.to);

      return (
        <>
          <span>{t({ message: 'Translation', context: 'wschat.mail' })}</span>
          <StyledQuiet>· {language}</StyledQuiet>
          <Button
            size="sm"
            variant="link"
            onClick={() => setIsShowingOriginal(!isShowingOriginal)}
          >
            {isShowingOriginal
              ? t({ message: 'Show translation', context: 'wschat.mail' })
              : t({ message: 'Show original', context: 'wschat.mail' })}
          </Button>
          {otherLanguageMenu}
        </>
      );
    }

    const language = isDefined(viewerLanguage)
      ? getLanguageName(viewerLanguage)
      : '';

    return (
      <>
        <Button
          size="sm"
          variant="ghost"
          startIcon={<IconLanguage />}
          onClick={() => {
            if (isDefined(viewerLanguage)) {
              void handleTranslate(viewerLanguage);
            }
          }}
        >
          {t({
            message: `Translate → ${language}`,
            context: 'wschat.mail',
          })}
        </Button>
        {otherLanguageMenu}
      </>
    );
  };

  return (
    <>
      {isOffered && <StyledPanel>{renderPanel()}</StyledPanel>}
      {isOffered && isDefined(failure) && (
        <StyledLine isFailure>{failure}</StyledLine>
      )}
      {isOffered && isTranslationShown && translation?.truncated === true && (
        <StyledLine>
          {t({
            message: 'This message is long, only its beginning was translated.',
            context: 'wschat.mail',
          })}
        </StyledLine>
      )}
      <EmailThreadMessageBody body={body} isDisplayed />
    </>
  );
};
