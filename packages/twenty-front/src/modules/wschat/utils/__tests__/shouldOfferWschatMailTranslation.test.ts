import { shouldOfferWschatMailTranslation } from '@/wschat/utils/shouldOfferWschatMailTranslation';

describe('shouldOfferWschatMailTranslation', () => {
  it.each([
    [
      'an English message to a Russian reader',
      'Hello, how are you?',
      'ru',
      true,
    ],
    ['a Russian message to a Russian reader', 'Привет, как дела?', 'ru', false],
    ['Russian with a Latin word', 'Условия | FAQ и доставка', 'ru', false],
    [
      'a Kyrgyz message to a Russian reader',
      'Саламатсызбы, үйгө келдим',
      'ru',
      true,
    ],
    [
      'a Kyrgyz message to a Kyrgyz reader',
      'Саламатсызбы, үйгө келдим',
      'ky',
      false,
    ],
    [
      'a Kazakh message to a Kazakh reader',
      'Сәлеметсіз бе, қалыңыз қалай',
      'kk',
      false,
    ],
    ['an English message to an English reader', 'Hello there', 'en', false],
    [
      'English with an accent to an English reader',
      'Café opens soon',
      'en',
      true,
    ],
    ['a reader language the rule does not know', 'Hello there', 'de', true],
    ['only a link', 'https://example.com/some/long/path', 'ru', false],
    ['only an address', 'someone@example.com', 'ru', false],
    ['fewer than three letters in a row', '👍 ok 12', 'ru', false],
    ['only newsletter padding', '\u200C\u200B\u00AD \u034F', 'ru', false],
    [
      'only an inline attachment',
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
      'ru',
      false,
    ],
  ])('%s: %s', (_, text, viewerLanguage, expected) => {
    expect(shouldOfferWschatMailTranslation(text, viewerLanguage)).toBe(
      expected,
    );
  });

  it('should not count a long encoded run as words', () => {
    expect(shouldOfferWschatMailTranslation('QUJD'.repeat(40), 'ru')).toBe(
      false,
    );
  });
});
