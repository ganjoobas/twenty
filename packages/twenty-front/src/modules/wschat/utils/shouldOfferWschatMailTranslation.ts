import { cleanWschatMailTextForTranslation } from '@/wschat/utils/cleanWschatMailTextForTranslation';

// WSChat's rule for its own «Перевести» (useMessageTranslation.ts there): three letters in a row
// outside links and addresses, and not obviously in the reader's language already
const hasWords = (text: string): boolean =>
  /\p{L}{3,}/u.test(
    text.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+/giu, ' '),
  );

const KYRGYZ_LETTERS = /[ңөү]/iu;
const KAZAKH_LETTERS = /[әғқұһі]/iu;

// Only the obvious, by letters; anything doubtful is left to the model
const looksLikeLanguage = (text: string, code: string): boolean => {
  const cyrillic = (text.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const latin = (text.match(/\p{Script=Latin}/gu) ?? []).length;
  const mostlyCyrillic = cyrillic > 0 && cyrillic >= latin * 2;
  const mostlyLatin = latin > 0 && latin >= cyrillic * 2;

  switch (code) {
    case 'ru':
      return (
        mostlyCyrillic &&
        !KYRGYZ_LETTERS.test(text) &&
        !KAZAKH_LETTERS.test(text)
      );
    case 'ky':
      return mostlyCyrillic && KYRGYZ_LETTERS.test(text);
    case 'kk':
      return mostlyCyrillic && KAZAKH_LETTERS.test(text);
    case 'en':
      return mostlyLatin && !/[^\p{ASCII}]/u.test(text);
    default:
      return false;
  }
};

export const shouldOfferWschatMailTranslation = (
  text: string,
  viewerLanguage: string,
): boolean => {
  const source = cleanWschatMailTextForTranslation(text);

  return hasWords(source) && !looksLikeLanguage(source, viewerLanguage);
};
