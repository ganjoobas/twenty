import { gql } from '@apollo/client';

// Written by hand, like GET_MY_TIMELINE_THREADS: the fork's operations are absent from the generated schema
export const GET_MY_MAIL_TRASH = gql`
  query GetMyMailTrash {
    getMyMailTrash {
      canDeleteInMailbox
      retentionDays
    }
  }
`;

export const DELETE_MY_MAIL_THREADS = gql`
  mutation DeleteMyMailThreads(
    $messageThreadIds: [UUID!]!
    $alsoInMailbox: Boolean!
  ) {
    deleteMyMailThreads(
      messageThreadIds: $messageThreadIds
      alsoInMailbox: $alsoInMailbox
    ) {
      messageThreadId
      outcome
      reason
    }
  }
`;

export const RESTORE_MY_MAIL_THREADS = gql`
  mutation RestoreMyMailThreads($messageThreadIds: [UUID!]!) {
    restoreMyMailThreads(messageThreadIds: $messageThreadIds) {
      messageThreadId
      outcome
      reason
    }
  }
`;
