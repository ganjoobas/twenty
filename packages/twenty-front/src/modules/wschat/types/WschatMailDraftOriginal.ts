// What the person wrote before a translation went in, and what went in
export type WschatMailDraftOriginal = {
  body: string;
  subject: string;
  translatedBody: string;
  // The subject put in, null when the subject was left alone
  translatedSubject: string | null;
  to: string;
};
