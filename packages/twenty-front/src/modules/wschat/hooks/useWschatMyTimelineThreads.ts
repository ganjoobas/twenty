import { useQuery } from '@apollo/client/react';
import { useState } from 'react';

import { TIMELINE_THREADS_DEFAULT_PAGE_SIZE } from '@/activities/emails/constants/Messaging';
import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { GET_MY_TIMELINE_THREADS } from '@/wschat/graphql/getMyTimelineThreads';
import {
  type WschatMailBox,
  type WschatMyTimelineThreadsQueryResult,
  type WschatMyTimelineThreadsQueryVariables,
} from '@/wschat/types/WschatMyTimelineThread';

export const useWschatMyTimelineThreads = (box: WschatMailBox) => {
  const apolloCoreClient = useApolloCoreClient();
  const [isFetchingMore, setIsFetchingMore] = useState(false);

  const { data, loading, error, fetchMore, refetch } = useQuery<
    WschatMyTimelineThreadsQueryResult,
    WschatMyTimelineThreadsQueryVariables
  >(GET_MY_TIMELINE_THREADS, {
    client: apolloCoreClient,
    variables: {
      page: 1,
      pageSize: TIMELINE_THREADS_DEFAULT_PAGE_SIZE,
      box,
    },
    fetchPolicy: 'cache-and-network',
  });

  const threads = data?.getMyTimelineThreads.timelineThreads ?? [];
  const totalNumberOfThreads =
    data?.getMyTimelineThreads.totalNumberOfThreads ?? 0;
  const hasMore = threads.length < totalNumberOfThreads;

  const fetchMoreThreads = async () => {
    if (!hasMore || isFetchingMore || loading) {
      return;
    }

    setIsFetchingMore(true);

    try {
      await fetchMore({
        variables: {
          page:
            Math.floor(threads.length / TIMELINE_THREADS_DEFAULT_PAGE_SIZE) + 1,
        },
        updateQuery: (previous, { fetchMoreResult }) => {
          const previousThreads =
            previous?.getMyTimelineThreads.timelineThreads ?? [];
          const knownIds = new Set(previousThreads.map(({ id }) => id));

          return {
            getMyTimelineThreads: {
              ...fetchMoreResult.getMyTimelineThreads,
              // A thread that moved up between two pages must not show twice
              timelineThreads: [
                ...previousThreads,
                ...fetchMoreResult.getMyTimelineThreads.timelineThreads.filter(
                  ({ id }) => !knownIds.has(id),
                ),
              ],
            },
          };
        },
      });
    } finally {
      setIsFetchingMore(false);
    }
  };

  return {
    threads,
    firstQueryLoading: loading && !data,
    isFetchingMore,
    fetchMoreThreads,
    error,
    refetch,
  };
};
