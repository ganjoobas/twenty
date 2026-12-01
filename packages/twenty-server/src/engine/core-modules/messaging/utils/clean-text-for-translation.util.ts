// WSChat refuses text carrying invisible or control characters (hidden instructions), and
// newsletters are full of them (preview padding of &zwnj; …): only this cleaned copy is translated.
// Every pattern stays linear: the input is mail anyone can send
const CONTROL_CHARACTERS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const INVISIBLE_CHARACTERS =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u034F]/g;
// The three below defuse exactly what WSChat refuses (app/Rules/PlainText.php there). The media
// type stops at ';' or any character outside it, so "data:data:…" stays linear
const DATA_URI = /data:[a-z0-9.+/-]+;base64,[A-Za-z0-9+/=]*/gi;
const LINK_OR_ENCODED_RUN = /(https?:\/\/\S+)|[A-Za-z0-9+/]{120,}=*/gi;
// A tag WSChat takes for code refuses the whole message; a look-alike bracket keeps it readable
const CODE_TAG_OPENING = /<(?=\s*(?:script|iframe|object|embed|img|svg)\b)/gi;
// A cut may leave half of a surrogate pair; WSChat cannot read such JSON at all
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const BLANK_LINE = /^[ \t\u00A0]+$/gm;
const THREE_OR_MORE_EMPTY_LINES = /\n{4,}/g;

export const cleanTextForTranslation = (text: string): string =>
  text
    .replace(CONTROL_CHARACTERS, '')
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(DATA_URI, '')
    // An encoded run has nothing to translate and WSChat refuses it; a link stays as it is
    .replace(
      LINK_OR_ENCODED_RUN,
      (_match, link: string | undefined) => link ?? ' ',
    )
    .replace(CODE_TAG_OPENING, '\u2039')
    .replace(/\r\n?/g, '\n')
    .replace(BLANK_LINE, '')
    .replace(THREE_OR_MORE_EMPTY_LINES, '\n\n')
    .replace(LONE_SURROGATE, '')
    .trim();
