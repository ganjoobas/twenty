// Which messages were translated, and to what (message id → language), so opening one again shows
// its stored translation at once; the newest last, at most this many
const WSCHAT_MAIL_TRANSLATED_MESSAGES_LOCAL_STORAGE_KEY =
  'wschat.mail.translatedMessages';
const WSCHAT_MAIL_TRANSLATED_MESSAGES_MAX_COUNT = 300;

type TranslatedMessage = [messageId: string, language: string];

const read = (): TranslatedMessage[] => {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(WSCHAT_MAIL_TRANSLATED_MESSAGES_LOCAL_STORAGE_KEY) ??
        '[]',
    );

    return Array.isArray(stored)
      ? stored.filter(
          (entry): entry is TranslatedMessage =>
            Array.isArray(entry) &&
            typeof entry[0] === 'string' &&
            typeof entry[1] === 'string',
        )
      : [];
  } catch {
    return [];
  }
};

export const getWschatMailTranslatedLanguage = (
  messageId: string,
): string | null =>
  read().find(([storedMessageId]) => storedMessageId === messageId)?.[1] ??
  null;

const write = (translatedMessages: TranslatedMessage[]) => {
  try {
    localStorage.setItem(
      WSCHAT_MAIL_TRANSLATED_MESSAGES_LOCAL_STORAGE_KEY,
      JSON.stringify(
        translatedMessages.slice(-WSCHAT_MAIL_TRANSLATED_MESSAGES_MAX_COUNT),
      ),
    );
  } catch {
    // Without storage the translation is only kept for this tab
  }
};

export const rememberWschatMailTranslatedMessage = (
  messageId: string,
  language: string,
) =>
  write([
    ...read().filter(([storedMessageId]) => storedMessageId !== messageId),
    [messageId, language],
  ]);

// Nothing stored on the server any more (expired): stop asking each time the message opens, unless
// the message was translated again meanwhile
export const forgetWschatMailTranslatedMessage = (
  messageId: string,
  language: string,
) =>
  write(
    read().filter(
      ([storedMessageId, storedLanguage]) =>
        storedMessageId !== messageId || storedLanguage !== language,
    ),
  );
