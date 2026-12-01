import { useQuery } from '@apollo/client/react';
import { useState } from 'react';
import { isDefined } from 'twenty-shared/utils';

import { TIMELINE_THREADS_DEFAULT_PAGE_SIZE } from '@/activities/emails/constants/Messaging';
import { useListenToBrowserEvent } from '@/browser-event/hooks/useListenToBrowserEvent';
import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME } from '@/wschat/constants/WschatMailChangedBrowserEventName';
import { GET_MY_TIMELINE_THREADS } from '@/wschat/graphql/getMyTimelineThreads';
import { fetchWschatMailPagesUntilNew } from '@/wschat/utils/fetchWschatMailPagesUntilNew';
import { mergeWschatRefreshedFirstPage } from '@/wschat/utils/mergeWschatRefreshedFirstPage';
import {
  type WschatMailBox,
  type WschatMailLabel,
  type WschatMyTimelineThreadsQueryResult,
  type WschatMyTimelineThreadsQueryVariables,
} from '@/wschat/types/WschatMyTimelineThread';

export const useWschatMyTimelineThreads = ({
  box,
  search,
  label,
}: {
  box: WschatMailBox;
  search: string | null;
  label: WschatMailLabel | null;
}) => {
  const apolloCoreClient = useApolloCoreClient();
  const [isFetchingMore, setIsFetchingMore] = useState(false);
  const category = label?.category ?? null;
  const folderName = label?.folderName ?? null;
  // Pages fetched for this box, label and search; a refresh of page 1 does not move it
  const pagingKey = JSON.stringify([box, category, folderName, search]);
  const [paging, setPaging] = useState({
    key: pagingKey,
    lastFetchedPage: 1,
    isExhausted: false,
  });
  const { lastFetchedPage, isExhausted } =
    paging.key === pagingKey
      ? paging
      : { lastFetchedPage: 1, isExhausted: false };

  const firstPageVariables: WschatMyTimelineThreadsQueryVariables = {
    page: 1,
    pageSize: TIMELINE_THREADS_DEFAULT_PAGE_SIZE,
    box,
    search,
    category,
    folderName,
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
  const isFirstPageShort =
    lastFetchedPage === 1 &&
    isDefined(data) &&
    threads.length < TIMELINE_THREADS_DEFAULT_PAGE_SIZE;
  const hasMore =
    !isExhausted && !isFirstPageShort && threads.length < totalNumberOfThreads;

  const fetchMoreThreads = async () => {
    if (!hasMore || isFetchingMore || loading) {
      return;
    }

    setIsFetchingMore(true);

    try {
      const result = await fetchWschatMailPagesUntilNew({
        nextPage: lastFetchedPage + 1,
        pageSize: TIMELINE_THREADS_DEFAULT_PAGE_SIZE,
        knownIds: new Set(threads.map(({ id }) => id)),
        fetchPage: async (page) => {
          const { data: fetched } = await fetchMore({
            variables: { page },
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

          return fetched?.getMyTimelineThreads.timelineThreads ?? [];
        },
      });

      setPaging({ key: pagingKey, ...result });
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

  // A delete or restore anywhere: a merge would keep the rows that left, so the list starts over from page 1
  const reload = async () => {
    setPaging({ key: pagingKey, lastFetchedPage: 1, isExhausted: false });

    try {
      await refetch(firstPageVariables);
    } catch {
      // The list keeps what it shows; the next refresh tries again
    }
  };

  useListenToBrowserEvent({
    eventName: WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME,
    onBrowserEvent: reload,
  });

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
