// The same cleaning as the server's `clean-text-for-translation.util.ts`: what WSChat would get
const CONTROL_CHARACTERS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const INVISIBLE_CHARACTERS =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u034F]/g;
const DATA_URI = /data:[^;,\s]*;base64,[A-Za-z0-9+/=]*/gi;
const LINK_OR_ENCODED_RUN = /(https?:\/\/\S+)|[A-Za-z0-9+/]{120,}=*/g;

export const cleanWschatMailTextForTranslation = (text: string): string =>
  text
    .replace(CONTROL_CHARACTERS, '')
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(DATA_URI, '')
    .replace(LINK_OR_ENCODED_RUN, (_, link: string | undefined) => link ?? ' ')
    .trim();
