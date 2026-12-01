// «Почта» translator (bridge README, "Mail translator"); WSChat takes at most 4000 characters a call
export const MY_MAIL_TRANSLATION_PART_MAX_LENGTH = 2000;
export const MY_MAIL_TRANSLATION_CONCURRENCY = 3;
export const MY_MAIL_TRANSLATION_INPUT_MAX_LENGTH = 30_000;
// The raw text is cut before cleaning, so no mail makes the cleaning itself long
export const MY_MAIL_TRANSLATION_RAW_INPUT_MAX_LENGTH = 120_000;
export const MY_MAIL_TRANSLATION_DRAFT_MAX_LENGTH = 200_000;
export const MY_MAIL_TRANSLATION_SUBJECT_MAX_LENGTH = 2000;

// One part; the whole operation answers before nginx in front of the CRM gives up (60 s)
export const MY_MAIL_TRANSLATION_PART_TIMEOUT_MS = 30_000;
export const MY_MAIL_TRANSLATION_DEADLINE_MS = 50_000;
export const MY_MAIL_TRANSLATOR_SETTINGS_TIMEOUT_MS = 10_000;

export const MY_MAIL_TRANSLATOR_SETTINGS_TTL_MS = 60_000;
export const MY_MAIL_TRANSLATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Error subcode the page reads to show WSChat's own phrase as it came
export const MY_MAIL_TRANSLATOR_REFUSED_SUBCODE = 'WSCHAT_TRANSLATOR_REFUSED';

// Refusals are WSChat's own Russian phrases, shown as they come; this one is the CRM's, in the same voice
export const MY_MAIL_TRANSLATION_DEADLINE_PHRASE =
  'Перевод занял слишком много времени — попробуйте ещё раз.';
