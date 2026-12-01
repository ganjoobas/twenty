import { gql } from '@apollo/client';

import { participantFragment } from '@/activities/emails/graphql/queries/fragments/participantFragment';

// Written by hand: the server query is the fork's (getMyTimelineThreads), absent from the generated schema
export const GET_MY_TIMELINE_THREADS = gql`
  query GetMyTimelineThreads(
    $page: Int!
    $pageSize: Int!
    $box: MyTimelineThreadsBox!
    $search: String
  ) {
    getMyTimelineThreads(
      page: $page
      pageSize: $pageSize
      box: $box
      search: $search
    ) {
      totalNumberOfThreads
      timelineThreads {
        id
        subject
        lastMessageBody
        lastMessageReceivedAt
        lastMessageDirection
        lastMessageIsDraft
        numberOfMessagesInThread
        counterpart {
          ...ParticipantFragment
        }
        counterpartCount
        channel {
          type
          provider
          applicationId
          conversationStyle
        }
      }
    }
  }
  ${participantFragment}
`;
