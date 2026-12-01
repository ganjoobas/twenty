import { type WschatMyTimelineThreadsQueryResult } from '@/wschat/types/WschatMyTimelineThread';

// A refreshed first page goes on top; pages loaded further down stay, minus the threads it brought up
export const mergeWschatRefreshedFirstPage = (
  previous: WschatMyTimelineThreadsQueryResult | undefined,
  freshFirstPage: WschatMyTimelineThreadsQueryResult,
): WschatMyTimelineThreadsQueryResult => {
  const freshThreads = freshFirstPage.getMyTimelineThreads.timelineThreads;
  const freshIds = new Set(freshThreads.map(({ id }) => id));

  return {
    getMyTimelineThreads: {
      ...freshFirstPage.getMyTimelineThreads,
      timelineThreads: [
        ...freshThreads,
        ...(previous?.getMyTimelineThreads.timelineThreads ?? []).filter(
          ({ id }) => !freshIds.has(id),
        ),
      ],
    },
  };
};
