import { gql } from '@apollo/client';

// Written by hand, like GET_MY_TIMELINE_THREADS: the fork's query is absent from the generated schema
export const GET_MY_MAIL_LABELS = gql`
  query GetMyMailLabels {
    getMyMailLabels {
      categories
      folderNames
    }
  }
`;
