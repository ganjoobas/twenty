import { cleanTextForTranslation } from 'src/engine/core-modules/messaging/utils/clean-text-for-translation.util';

const ENCODED_RUN = 'QUJD'.repeat(40);

describe('cleanTextForTranslation', () => {
  it('should drop control characters but keep line breaks and tabs', () => {
    expect(
      cleanTextForTranslation('a\x00b\x08c\x0Bd\x0Ce\x0Ff\x1Fg\x7Fh\ti\nj'),
    ).toBe('abcdefgh\ti\nj');
  });

  it.each([
    ['zero width space', '\u200B'],
    ['right-to-left mark', '\u200F'],
    ['embedding', '\u202A'],
    ['override', '\u202E'],
    ['word joiner', '\u2060'],
    ['invisible plus', '\u2064'],
    ['isolate', '\u2066'],
    ['pop isolate', '\u2069'],
    ['byte order mark', '\uFEFF'],
    ['soft hyphen', '\u00AD'],
    ['grapheme joiner', '\u034F'],
  ])('should drop the invisible %s', (_, character) => {
    expect(cleanTextForTranslation(`Hel${character}lo`)).toBe('Hello');
  });

  it('should cut an inline attachment out whole', () => {
    expect(
      cleanTextForTranslation('See data:image/png;base64,iVBORw0KGgo= here'),
    ).toBe('See  here');
  });

  it('should blank a long encoded run but leave one inside a link', () => {
    expect(cleanTextForTranslation(`before ${ENCODED_RUN}== after`)).toBe(
      'before   after',
    );
    expect(
      cleanTextForTranslation(`open https://example.com/${ENCODED_RUN} now`),
    ).toBe(`open https://example.com/${ENCODED_RUN} now`);
    expect(cleanTextForTranslation('A'.repeat(119))).toBe('A'.repeat(119));
  });

  it('should fold empty lines and trim the edges', () => {
    expect(
      cleanTextForTranslation(
        '  \r\nOne\r\n \u00A0\n\n\n\nTwo\n\n\nThree\n\nFour\n\n  ',
      ),
    ).toBe('One\n\nTwo\n\n\nThree\n\nFour');
  });

  it('should defuse tags WSChat takes for code and leave other brackets', () => {
    expect(
      cleanTextForTranslation(
        'a <script>x</script> b <\n IMG src=1> c </svg> d <b>bold</b> 2 < 3',
      ),
    ).toBe(
      'a \u2039script>x</script> b \u2039\n IMG src=1> c </svg> d <b>bold</b> 2 < 3',
    );
  });

  it.each([
    ['repeated data: prefixes', 'data:'.repeat(80_000)],
    ['a data: prefix with a long type', `data:${'a'.repeat(400_000)}`],
    ['runs just under the encoded length', `${'A'.repeat(119)} `.repeat(3_400)],
    ['repeated links', 'http://'.repeat(60_000)],
    ['a blank line that is not', `${' '.repeat(400_000)}x`],
    ['repeated tag openings', '< '.repeat(200_000)],
    ['a tag opening before a long blank', `<${'\n'.repeat(400_000)}`],
    [
      'a data: prefix with a long type and no end',
      `data:${'a/'.repeat(200_000)}`,
    ],
  ])('should clean hostile input quickly: %s', (_, text) => {
    // The suite fakes timers, `performance` included
    jest.useRealTimers();
    const startedAt = performance.now();

    cleanTextForTranslation(text);

    expect(performance.now() - startedAt).toBeLessThan(200);
  });

  it('should drop half of a surrogate pair left by a cut', () => {
    expect(cleanTextForTranslation('ab\uD83D')).toBe('ab');
    expect(cleanTextForTranslation('\uDE00ab')).toBe('ab');
    expect(cleanTextForTranslation('a😀b')).toBe('a😀b');
  });

  // WSChat's own check of a translated text, as in app/Rules/PlainText.php there (PHP's
  // patterns written for JavaScript); whatever it refuses must pass once cleaned
  describe('against WSChat PlainText', () => {
    const isPlainForWschat = (text: string) =>
      !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(text) &&
      !/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/.test(
        text,
      ) &&
      !/data:[a-z0-9.+/-]+;base64,/i.test(text) &&
      !/<\s*(script|iframe|object|embed|img|svg)\b/i.test(text) &&
      !/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{120,}={0,2}(?![A-Za-z0-9+/])/.test(
        text.replace(/https?:\/\/\S+/gi, ' '),
      );

    it.each([
      ['a control character', 'Hello\x07 there'],
      ['a zero-width space', 'Hel\u200Blo'],
      ['a bidi override', 'Hello \u202Eereht'],
      [
        'an inline file with a long type',
        `data:${'x'.repeat(300)}/y;base64,AAAA`,
      ],
      ['a script tag', 'see <script>alert(1)</script>'],
      ['a tag across a line break', 'see <\n\n  IMG src=x>'],
      ['a tag after spaces and tabs', 'see < \t  svg>'],
      ['an encoded run', `before ${'QUJD'.repeat(40)}== after`],
      [
        'an encoded run next to an upper-case link',
        `HTTPS://example.com ${'QUJD'.repeat(40)}`,
      ],
    ])('should pass once cleaned: %s', (_, text) => {
      expect(isPlainForWschat(text)).toBe(false);
      expect(isPlainForWschat(cleanTextForTranslation(text))).toBe(true);
    });

    it('should leave a link with a long encoded path as it is', () => {
      const text = `open HTTPS://example.com/${'QUJD'.repeat(40)} now`;

      expect(cleanTextForTranslation(text)).toBe(text);
      expect(isPlainForWschat(text)).toBe(true);
    });
  });

  it('should leave nothing of a text made only of padding', () => {
    expect(cleanTextForTranslation('\u200C\u200B \u00AD\n\n')).toBe('');
  });
});
