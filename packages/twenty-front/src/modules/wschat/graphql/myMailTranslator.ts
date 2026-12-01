import { gql } from '@apollo/client';

// Written by hand, like GET_MY_MAIL_TRASH: the fork's operations are absent from the generated schema
export const GET_MY_MAIL_TRANSLATOR = gql`
  query GetMyMailTranslator {
    getMyMailTranslator {
      enabled
      reason
      viewerLanguage
      suggestedLanguages
      languages {
        code
        name
      }
    }
  }
`;

export const TRANSLATE_MY_MAIL_MESSAGE = gql`
  mutation TranslateMyMailMessage(
    $messageId: UUID!
    $to: String!
    $onlyStored: Boolean
  ) {
    translateMyMailMessage(
      messageId: $messageId
      to: $to
      onlyStored: $onlyStored
    ) {
      language
      to
      text
      subject
      truncated
      same
    }
  }
`;

export const TRANSLATE_MY_MAIL_DRAFT = gql`
  mutation TranslateMyMailDraft(
    $text: String!
    $subject: String
    $to: String!
  ) {
    translateMyMailDraft(text: $text, subject: $subject, to: $to) {
      language
      to
      text
      subject
      truncated
      same
    }
  }
`;
