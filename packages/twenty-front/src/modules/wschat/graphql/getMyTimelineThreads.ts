import { gql } from '@apollo/client';

import { participantFragment } from '@/activities/emails/graphql/queries/fragments/participantFragment';

// Written by hand: the server query is the fork's (getMyTimelineThreads), absent from the generated schema
export const GET_MY_TIMELINE_THREADS = gql`
  query GetMyTimelineThreads(
    $page: Int!
    $pageSize: Int!
    $box: MyTimelineThreadsBox!
    $search: String
    $category: MyMailCategory
    $folderName: String
  ) {
    getMyTimelineThreads(
      page: $page
      pageSize: $pageSize
      box: $box
      search: $search
      category: $category
      folderName: $folderName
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
        isToSelf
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
