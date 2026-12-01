// A part to translate and the text that followed it in the original; joining every
// `text + separator` in order gives the original back exactly
export type TranslationPart = { text: string; separator: string };

const PARAGRAPH_BREAK = /(\r?\n[ \t]*\r?\n\s*)/;
const LINE_BREAK = /(\r?\n)/;
const SENTENCE_END = /((?<=[.!?…])\s+)/;

const SPLIT_LEVELS = [PARAGRAPH_BREAK, LINE_BREAK, SENTENCE_END];

const splitBy = (text: string, pattern: RegExp): TranslationPart[] => {
  // A capturing pattern keeps the separators at the odd positions
  const tokens = text.split(pattern);
  const parts: TranslationPart[] = [];

  for (let index = 0; index < tokens.length; index += 2) {
    parts.push({ text: tokens[index], separator: tokens[index + 1] ?? '' });
  }

  return parts;
};

const cutHard = (text: string, maxLength: number): TranslationPart[] => {
  const parts: TranslationPart[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + maxLength, text.length);
    const lastCode = text.charCodeAt(end - 1);

    // Never between the two halves of a surrogate pair (emoji); a limit of 1 takes the pair whole
    if (end < text.length && lastCode >= 0xd800 && lastCode <= 0xdbff) {
      end = end - 1 > start ? end - 1 : end + 1;
    }

    parts.push({ text: text.slice(start, end), separator: '' });
    start = end;
  }

  return parts;
};

const splitToFit = (
  text: string,
  maxLength: number,
  level: number,
): TranslationPart[] => {
  if (text.length <= maxLength) {
    return [{ text, separator: '' }];
  }

  if (level >= SPLIT_LEVELS.length) {
    return cutHard(text, maxLength);
  }

  return splitBy(text, SPLIT_LEVELS[level]).flatMap(({ text, separator }) => {
    const parts = splitToFit(text, maxLength, level + 1);

    parts[parts.length - 1] = { ...parts[parts.length - 1], separator };

    return parts;
  });
};

// Paragraphs first, then lines, then sentences, a hard cut only as the last resort;
// neighbours are packed back together while they fit
export const splitTextForTranslation = (
  text: string,
  maxLength: number,
): TranslationPart[] => {
  const parts: TranslationPart[] = [];

  for (const piece of splitToFit(text, maxLength, 0)) {
    const last = parts[parts.length - 1];

    if (
      last !== undefined &&
      last.text.length + last.separator.length + piece.text.length <= maxLength
    ) {
      last.text = last.text + last.separator + piece.text;
      last.separator = piece.separator;
      continue;
    }

    parts.push({ ...piece });
  }

  return parts;
};

export const joinTranslationParts = (
  parts: TranslationPart[],
  translations: string[],
): string =>
  parts
    .map(({ separator }, index) => `${translations[index]}${separator}`)
    .join('');

const BREAKS_BY_PREFERENCE = [
  /\r?\n[ \t]*\r?\n/g,
  /\r?\n/g,
  /(?<=[.!?\u2026])\s/g,
];

// The beginning of a text too long to translate whole, cut where a paragraph ends, else a line,
// else a sentence; a break in the first half would throw most of the text away, so it is passed over
export const truncateTextForTranslation = (
  text: string,
  maxLength: number,
): { text: string; truncated: boolean } => {
  if (text.length <= maxLength) {
    return { text, truncated: false };
  }

  const head = text.slice(0, maxLength);

  for (const pattern of BREAKS_BY_PREFERENCE) {
    const breaks = [...head.matchAll(pattern)];
    const lastBreak = breaks[breaks.length - 1];

    if (lastBreak?.index !== undefined && lastBreak.index > maxLength / 2) {
      return { text: head.slice(0, lastBreak.index), truncated: true };
    }
  }

  return { text: takeTextBeginning(text, maxLength), truncated: true };
};

// At most `maxLength` characters from the start, never ending inside a surrogate pair
export const takeTextBeginning = (text: string, maxLength: number): string =>
  text.length <= maxLength ? text : cutHard(text, maxLength)[0].text;
