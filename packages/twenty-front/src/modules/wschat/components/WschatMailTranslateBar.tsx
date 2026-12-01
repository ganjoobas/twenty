import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useId, useState } from 'react';
import { isDefined, type TipTapNode } from 'twenty-shared/utils';
import { IconChevronDown } from 'twenty-ui/icon';
import { IconButton } from 'twenty-ui/components/input';
import { Button } from 'twenty-ui/primitives/input';
import { Tooltip } from 'twenty-ui/primitives/surfaces';
import { themeCssVariables } from 'twenty-ui/theme';

import { emailComposerDraftFamilyState } from '@/activities/emails/states/emailComposerDraftFamilyState';
import { type EmailComposerState } from '@/activities/emails/types/EmailComposerState';
import { useAtomFamilyState } from '@/ui/utilities/state/jotai/hooks/useAtomFamilyState';
import { useAtomFamilyStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomFamilyStateValue';
import { WSCHAT_MAIL_DRAFT_SUBJECT_MAX_LENGTH } from '@/wschat/constants/WschatMailDraftSubjectMaxLength';
import { WSCHAT_MAIL_DRAFT_TEXT_MAX_LENGTH } from '@/wschat/constants/WschatMailDraftTextMaxLength';
import { WschatMailTranslateLanguageMenu } from '@/wschat/components/WschatMailTranslateLanguageMenu';
import { useWschatMailTranslationFailureText } from '@/wschat/hooks/useWschatMailTranslationFailureText';
import { useWschatMailTranslationRequests } from '@/wschat/hooks/useWschatMailTranslationRequests';
import { useWschatMailTranslator } from '@/wschat/hooks/useWschatMailTranslator';
import { wschatMailSourceLanguageFamilyState } from '@/wschat/states/wschatMailSourceLanguageFamilyState';
import { type WschatMailDraftOriginal } from '@/wschat/types/WschatMailDraftOriginal';
import { type WschatMailReplyContext } from '@/wschat/types/WschatMailReplyContext';
import { type WschatMailTranslation } from '@/wschat/types/WschatMailTranslator';
import { buildWschatMailTranslatedDraft } from '@/wschat/utils/buildWschatMailTranslatedDraft';
import { getWschatMailTranslationFailure } from '@/wschat/utils/getWschatMailTranslationFailure';
import { readWschatMailDraftForTranslation } from '@/wschat/utils/readWschatMailDraftForTranslation';

const StyledBar = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${themeCssVariables.spacing[1]};
  margin-bottom: ${themeCssVariables.spacing[1]};
`;

// One line whatever the width: the start squeezes with ellipses, the buttons at the end never do
const StyledRow = styled.div`
  align-items: center;
  display: flex;
  flex-wrap: nowrap;
  gap: ${themeCssVariables.spacing[1]};
  min-height: ${themeCssVariables.spacing[6]};
  min-width: 0;
`;

const StyledRowStart = styled.div`
  align-items: center;
  display: flex;
  flex: 1 1 auto;
  gap: ${themeCssVariables.spacing[1]};
  min-width: 0;
  overflow: hidden;
`;

// The chip's own label already ends in an ellipsis once the button is narrower than it
const StyledChip = styled.div`
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
`;

const StyledRowLabel = styled.span`
  color: ${themeCssVariables.font.color.secondary};
  font-size: ${themeCssVariables.font.size.sm};
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const StyledLine = styled.div<{ isFailure?: boolean }>`
  align-items: center;
  color: ${({ isFailure }) =>
    isFailure
      ? themeCssVariables.color.red
      : themeCssVariables.font.color.secondary};
  display: flex;
  flex-wrap: wrap;
  font-size: ${themeCssVariables.font.size.sm};
  gap: ${themeCssVariables.spacing[1]};
`;

const StyledQuiet = styled.span`
  color: ${themeCssVariables.font.color.tertiary};
`;

// Only a fallback where no thread is known
const REPLY_SUBJECT_PATTERN = /^\s*(re|fwd?)\s*:/i;

type WschatMailTranslateBarNotice =
  | { kind: 'same'; to: string }
  | { kind: 'failure'; text: string };

// An answer is put in only after the render that follows it, against the body as it is then
type WschatMailArrivedTranslation = {
  result: WschatMailTranslation;
  to: string;
  sentBody: string;
  sentSubject: string;
  // The text or subject was cut to the mutation's limits before it went
  isCut: boolean;
  sourceBody: string;
  sourceSubject: string;
  isSubjectSent: boolean;
  keptBlocks: TipTapNode[];
};

type WschatMailTranslateBarProps = {
  composerState: Pick<
    EmailComposerState,
    'body' | 'setBody' | 'subject' | 'setSubject'
  >;
  // Set when replying in a thread
  replyContext?: WschatMailReplyContext;
};

// Translate what is being written, reply or new message (bridge README, "Mail translator")
export const WschatMailTranslateBar = ({
  composerState,
  replyContext,
}: WschatMailTranslateBarProps) => {
  const { t } = useLingui();
  const dropdownId = `wschat-mail-translate-draft-${useId()}`;
  const { translator, getLanguageName } = useWschatMailTranslator();
  const { translateDraft } = useWschatMailTranslationRequests();
  const getFailureText = useWschatMailTranslationFailureText();
  const threadId = replyContext?.threadId;
  const draftKey = replyContext?.draftKey;
  const wschatMailSourceLanguage = useAtomFamilyStateValue(
    wschatMailSourceLanguageFamilyState,
    threadId ?? '',
  );
  // The own text lives in the reply's draft record, so it is sent, dropped and kept exactly with it
  const [emailComposerDraft, setEmailComposerDraft] = useAtomFamilyState(
    emailComposerDraftFamilyState,
    draftKey ?? '',
  );
  const [localOriginal, setLocalOriginal] =
    useState<WschatMailDraftOriginal | null>(null);
  const [notice, setNotice] = useState<WschatMailTranslateBarNotice | null>(
    null,
  );
  const [isPending, setIsPending] = useState(false);
  const [arrived, setArrived] = useState<WschatMailArrivedTranslation | null>(
    null,
  );

  const { body, subject, setBody, setSubject } = composerState;
  const original = isDefined(draftKey)
    ? (emailComposerDraft?.wschatMailOriginal ?? null)
    : localOriginal;
  // Called after the body is set, so the draft record exists by then
  const setOriginal = (nextOriginal: WschatMailDraftOriginal | null) => {
    if (!isDefined(draftKey)) {
      setLocalOriginal(nextOriginal);

      return;
    }

    setEmailComposerDraft((draft) =>
      isDefined(draft) ? { ...draft, wschatMailOriginal: nextOriginal } : draft,
    );
  };
  const isReply = isDefined(threadId) || REPLY_SUBJECT_PATTERN.test(subject);

  useEffect(() => {
    if (!isDefined(arrived)) {
      return;
    }

    setArrived(null);

    const { result, to } = arrived;
    const showChanged = () =>
      setNotice({
        kind: 'failure',
        text: t({
          message:
            'The text changed while it was being translated, press again.',
          context: 'wschat.mail',
        }),
      });

    if (body !== arrived.sentBody) {
      showChanged();

      return;
    }

    // Cutting someone's message short without a word is worse than not translating it
    if (result.truncated || arrived.isCut) {
      setNotice({
        kind: 'failure',
        text: t({
          message: 'The text is long, only its beginning was translated.',
          context: 'wschat.mail',
        }),
      });

      return;
    }

    if (result.same) {
      setNotice({ kind: 'same', to });

      return;
    }

    // A subject the person changed while the translation was on its way stays his
    const translatedSubject =
      arrived.isSubjectSent &&
      isDefined(result.subject) &&
      subject === arrived.sentSubject
        ? result.subject
        : null;
    // A text already in `to` comes back null while the subject was translated
    const isTextTranslated = isDefined(result.text);

    // Only the subject was translated, and the person has changed it since
    if (
      !isTextTranslated &&
      !isDefined(translatedSubject) &&
      isDefined(result.subject)
    ) {
      showChanged();

      return;
    }

    // An empty translation would leave a body with nothing in it
    if (
      (isTextTranslated && result.text?.trim() === '') ||
      (!isTextTranslated && !isDefined(translatedSubject))
    ) {
      setNotice({ kind: 'failure', text: getFailureText({ kind: 'failed' }) });

      return;
    }

    const translatedBody = isTextTranslated
      ? buildWschatMailTranslatedDraft(result.text ?? '', arrived.keptBlocks)
      : body;

    setBody(translatedBody);

    if (isDefined(translatedSubject)) {
      setSubject(translatedSubject);
    }

    // The first own text stays the one «Вернуть мой текст» gives back, until it is used
    setOriginal({
      body: original?.body ?? arrived.sourceBody,
      subject: original?.subject ?? arrived.sourceSubject,
      translatedBody,
      translatedSubject:
        translatedSubject ?? original?.translatedSubject ?? null,
      to,
    });
    setNotice(null);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived]);

  if (!translator.enabled) {
    return null;
  }

  // Unchanged since it went in, the translation is not the person's text: the own text is
  const isSubjectTranslationUnchanged =
    isDefined(original?.translatedSubject) &&
    subject === original.translatedSubject;
  const sourceBody =
    isDefined(original) && body === original.translatedBody
      ? original.body
      : body;
  const sourceSubject =
    isDefined(original) && isSubjectTranslationUnchanged
      ? original.subject
      : subject;
  const source = readWschatMailDraftForTranslation(sourceBody);
  const isEmpty = source.kind === 'text' && source.text.trim() === '';

  const offeredSourceLanguage =
    isDefined(wschatMailSourceLanguage) &&
    wschatMailSourceLanguage !== translator.viewerLanguage
      ? wschatMailSourceLanguage
      : null;
  const chips = [
    ...(isDefined(offeredSourceLanguage) ? [offeredSourceLanguage] : []),
    ...translator.suggestedLanguages.filter(
      (code) => code !== offeredSourceLanguage,
    ),
  ];

  const handleTranslate = async (to: string) => {
    if (isPending || isEmpty) {
      return;
    }

    if (source.kind === 'hasInserts') {
      setNotice({
        kind: 'failure',
        text: t({
          message:
            'The text has inserts the translation would not keep. Remove them or translate the text before the insert.',
          context: 'wschat.mail',
        }),
      });

      return;
    }

    const isSubjectSent = !isReply && sourceSubject.trim() !== '';

    setIsPending(true);
    setNotice(null);

    try {
      const isCut =
        source.text.length > WSCHAT_MAIL_DRAFT_TEXT_MAX_LENGTH ||
        (isSubjectSent &&
          sourceSubject.length > WSCHAT_MAIL_DRAFT_SUBJECT_MAX_LENGTH);
      const result = await translateDraft({
        text: source.text.slice(0, WSCHAT_MAIL_DRAFT_TEXT_MAX_LENGTH),
        subject: isSubjectSent
          ? sourceSubject.slice(0, WSCHAT_MAIL_DRAFT_SUBJECT_MAX_LENGTH)
          : null,
        to,
      });

      if (!isDefined(result)) {
        setNotice({
          kind: 'failure',
          text: getFailureText({ kind: 'failed' }),
        });

        return;
      }

      setArrived({
        result,
        to,
        sentBody: body,
        sentSubject: subject,
        isCut,
        sourceBody,
        sourceSubject,
        isSubjectSent,
        keptBlocks: source.keptBlocks,
      });
    } catch (error) {
      setNotice({
        kind: 'failure',
        text: getFailureText(getWschatMailTranslationFailure(error)),
      });
    } finally {
      setIsPending(false);
    }
  };

  const handleRestore = () => {
    if (!isDefined(original)) {
      return;
    }

    setBody(original.body);

    // A subject the person edited after the translation is his own now
    if (isSubjectTranslationUnchanged) {
      setSubject(original.subject);
    }

    setOriginal(null);
    setNotice(null);
  };

  const isDisabled = isPending || isEmpty;
  const translationLanguage = isDefined(original)
    ? getLanguageName(original.to)
    : '';
  const language = notice?.kind === 'same' ? getLanguageName(notice.to) : '';

  const otherLanguageLabel = t({
    message: 'Other language',
    context: 'wschat.mail',
  });

  return (
    <StyledBar>
      <StyledRow>
        <StyledRowStart>
          {isPending ? (
            <StyledRowLabel>
              <StyledQuiet>
                {t({ message: 'Translating…', context: 'wschat.mail' })}
              </StyledQuiet>
            </StyledRowLabel>
          ) : isDefined(original) ? (
            <StyledRowLabel>
              {t({ message: 'Translation', context: 'wschat.mail' })}{' '}
              <StyledQuiet>· {translationLanguage}</StyledQuiet>
            </StyledRowLabel>
          ) : (
            chips.map((code) => (
              <StyledChip key={code}>
                <Tooltip content={getLanguageName(code)}>
                  <Button
                    size="sm"
                    variant={
                      code === offeredSourceLanguage ? 'soft' : 'outline'
                    }
                    color={
                      code === offeredSourceLanguage ? 'accent' : 'neutral'
                    }
                    disabled={isDisabled}
                    onClick={() => handleTranslate(code)}
                  >
                    {`→ ${getLanguageName(code)}`}
                  </Button>
                </Tooltip>
              </StyledChip>
            ))
          )}
        </StyledRowStart>
        {isDefined(original) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={isPending}
            onClick={handleRestore}
          >
            {t({ message: 'Restore my text', context: 'wschat.mail' })}
          </Button>
        )}
        {translator.languages.length > 0 && (
          <WschatMailTranslateLanguageMenu
            dropdownId={dropdownId}
            languages={translator.languages}
            selectedCode={original?.to}
            disabled={isDisabled}
            onSelect={handleTranslate}
            clickableComponent={
              <IconButton
                size="sm"
                variant="outline"
                disabled={isDisabled}
                aria-label={otherLanguageLabel}
                tooltip={otherLanguageLabel}
              >
                <IconChevronDown />
              </IconButton>
            }
          />
        )}
      </StyledRow>
      {notice?.kind === 'same' && (
        <StyledLine>
          <StyledQuiet>
            {t({
              message: `This text is already in this language (${language}).`,
              context: 'wschat.mail',
            })}
          </StyledQuiet>
        </StyledLine>
      )}
      {notice?.kind === 'failure' && (
        <StyledLine isFailure>{notice.text}</StyledLine>
      )}
    </StyledBar>
  );
};
