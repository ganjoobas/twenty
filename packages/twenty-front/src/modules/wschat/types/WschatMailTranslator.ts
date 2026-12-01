export type WschatMailTranslatorLanguage = { code: string; name: string };

export type WschatMailTranslator = {
  enabled: boolean;
  reason: string | null;
  viewerLanguage: string | null;
  suggestedLanguages: string[];
  languages: WschatMailTranslatorLanguage[];
};

export type WschatMailTranslation = {
  // Language of the original
  language: string | null;
  to: string;
  // null with `same`: the original is the text
  text: string | null;
  subject: string | null;
  truncated: boolean;
  same: boolean;
};

export type WschatMyMailTranslatorQueryResult = {
  getMyMailTranslator: WschatMailTranslator;
};

export type WschatTranslateMyMailMessageMutationResult = {
  translateMyMailMessage: WschatMailTranslation | null;
};

export type WschatTranslateMyMailDraftMutationResult = {
  translateMyMailDraft: WschatMailTranslation;
};
