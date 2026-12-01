import { useQuery } from '@apollo/client/react';
import { useState } from 'react';

import { TIMELINE_THREADS_DEFAULT_PAGE_SIZE } from '@/activities/emails/constants/Messaging';
import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { GET_MY_TIMELINE_THREADS } from '@/wschat/graphql/getMyTimelineThreads';
import { mergeWschatRefreshedFirstPage } from '@/wschat/utils/mergeWschatRefreshedFirstPage';
import {
  type WschatMailBox,
  type WschatMyTimelineThreadsQueryResult,
  type WschatMyTimelineThreadsQueryVariables,
} from '@/wschat/types/WschatMyTimelineThread';

export const useWschatMyTimelineThreads = ({
  box,
  search,
}: {
  box: WschatMailBox;
  search: string | null;
}) => {
  const apolloCoreClient = useApolloCoreClient();
  const [isFetchingMore, setIsFetchingMore] = useState(false);

  const firstPageVariables: WschatMyTimelineThreadsQueryVariables = {
    page: 1,
    pageSize: TIMELINE_THREADS_DEFAULT_PAGE_SIZE,
    box,
    search,
  };

  const { data, loading, error, fetchMore, refetch, updateQuery } = useQuery<
    WschatMyTimelineThreadsQueryResult,
    WschatMyTimelineThreadsQueryVariables
  >(GET_MY_TIMELINE_THREADS, {
    client: apolloCoreClient,
    variables: firstPageVariables,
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

  // Not cached on its own, so the loaded pages are never replaced by page 1 alone; merged by thread id
  const refreshFirstPage = async () => {
    if (loading || isFetchingMore) {
      return;
    }

    try {
      const { data: freshFirstPage } = await apolloCoreClient.query<
        WschatMyTimelineThreadsQueryResult,
        WschatMyTimelineThreadsQueryVariables
      >({
        query: GET_MY_TIMELINE_THREADS,
        variables: firstPageVariables,
        fetchPolicy: 'no-cache',
      });

      if (freshFirstPage !== undefined) {
        updateQuery((previous) =>
          mergeWschatRefreshedFirstPage(
            previous as WschatMyTimelineThreadsQueryResult | undefined,
            freshFirstPage,
          ),
        );
      }
    } catch {
      // A failed background refresh keeps the list as it is; the next one tries again
    }
  };

  return {
    threads,
    refreshFirstPage,
    firstQueryLoading: loading && !data,
    isFetchingMore,
    fetchMoreThreads,
    error,
    refetch,
  };
};
