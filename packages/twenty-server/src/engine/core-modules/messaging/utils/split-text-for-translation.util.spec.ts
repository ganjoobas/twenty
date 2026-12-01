import {
  joinTranslationParts,
  splitTextForTranslation,
  takeTextBeginning,
  truncateTextForTranslation,
} from 'src/engine/core-modules/messaging/utils/split-text-for-translation.util';

const rejoin = (text: string, maxLength: number) => {
  const parts = splitTextForTranslation(text, maxLength);

  return joinTranslationParts(
    parts,
    parts.map(({ text }) => text),
  );
};

describe('splitTextForTranslation', () => {
  it('should keep a short text whole', () => {
    expect(splitTextForTranslation('Hello there', 50)).toEqual([
      { text: 'Hello there', separator: '' },
    ]);
  });

  it('should cut at paragraphs and pack neighbours that fit together', () => {
    const text = 'aaaa\n\nbbbb\n\ncccccccccc';

    expect(splitTextForTranslation(text, 10)).toEqual([
      { text: 'aaaa\n\nbbbb', separator: '\n\n' },
      { text: 'cccccccccc', separator: '' },
    ]);
  });

  it('should fall back to lines, then sentences, then a hard cut', () => {
    expect(splitTextForTranslation('line one\nline two', 10)).toEqual([
      { text: 'line one', separator: '\n' },
      { text: 'line two', separator: '' },
    ]);
    expect(splitTextForTranslation('First one. Second one.', 12)).toEqual([
      { text: 'First one.', separator: ' ' },
      { text: 'Second one.', separator: '' },
    ]);
    expect(splitTextForTranslation('abcdefghij', 4)).toEqual([
      { text: 'abcd', separator: '' },
      { text: 'efgh', separator: '' },
      { text: 'ij', separator: '' },
    ]);
  });

  it('should take a surrogate pair whole under a limit of one', () => {
    expect(splitTextForTranslation('𠮷a', 1)).toEqual([
      { text: '𠮷', separator: '' },
      { text: 'a', separator: '' },
    ]);
  });

  it('should never cut an emoji in half', () => {
    const parts = splitTextForTranslation('abc😀def', 4);

    expect(parts.map(({ text }) => text)).toEqual(['abc', '😀de', 'f']);
  });

  it('should give back the original text exactly, separators included', () => {
    const text =
      'Hi,\r\n\r\nFirst paragraph. It has two sentences!\n \n\nSecond\nwith lines.\n\n';

    for (const maxLength of [5, 12, 20, 1000]) {
      expect(rejoin(text, maxLength)).toBe(text);
      for (const { text: partText } of splitTextForTranslation(
        text,
        maxLength,
      )) {
        expect(partText.length).toBeLessThanOrEqual(maxLength);
      }
    }
  });
});

describe('truncateTextForTranslation', () => {
  it('should leave a text within the ceiling as it is', () => {
    expect(truncateTextForTranslation('short', 10)).toEqual({
      text: 'short',
      truncated: false,
    });
  });

  it('should cut at the last paragraph end within the ceiling', () => {
    expect(truncateTextForTranslation('aaa\n\nbbb\n\nccc', 11)).toEqual({
      text: 'aaa\n\nbbb',
      truncated: true,
    });
  });

  it('should pass over a paragraph end in the first half for a later line end', () => {
    const text = `Hi\n\n${'line of text\n'.repeat(10)}`;

    expect(truncateTextForTranslation(text, 100)).toEqual({
      text: `Hi\n\n${'line of text\n'.repeat(6)}line of text`,
      truncated: true,
    });
  });

  it('should fall back to a sentence end, still past the half', () => {
    expect(
      truncateTextForTranslation('One. Two words here. Three more words', 30),
    ).toEqual({ text: 'One. Two words here.', truncated: true });
  });

  it('should not end a hard cut inside a surrogate pair', () => {
    // An emoji on characters 29 999 and 30 000 of a text with no break at all
    const text = `${'a'.repeat(29_999)}😀${'b'.repeat(10)}`;

    const { text: beginning } = truncateTextForTranslation(text, 30_000);

    expect(beginning).toBe('a'.repeat(29_999));
  });

  it('should cut at a line end when there is no paragraph, else hard', () => {
    expect(truncateTextForTranslation('aaa\nbbb\nccc', 9)).toEqual({
      text: 'aaa\nbbb',
      truncated: true,
    });
    expect(truncateTextForTranslation('abcdefghij', 4)).toEqual({
      text: 'abcd',
      truncated: true,
    });
  });
});

describe('takeTextBeginning', () => {
  it('should keep a whole surrogate pair out rather than half of it', () => {
    expect(takeTextBeginning('ab😀', 3)).toBe('ab');
    expect(takeTextBeginning('ab😀', 4)).toBe('ab😀');
  });
});
