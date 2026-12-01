import { type WschatMyTimelineThread } from '@/wschat/types/WschatMyTimelineThread';
import { mergeWschatRefreshedFirstPage } from '@/wschat/utils/mergeWschatRefreshedFirstPage';

const thread = (id: string, subject = id): WschatMyTimelineThread => ({
  id,
  subject,
  lastMessageBody: '',
  lastMessageReceivedAt: '2026-12-01T10:00:00.000Z',
  lastMessageDirection: 'INCOMING',
  lastMessageIsDraft: false,
  numberOfMessagesInThread: 1,
  counterpart: null,
  counterpartCount: 0,
  isToSelf: false,
  channel: null,
});

const result = (threads: WschatMyTimelineThread[], total: number) => ({
  getMyTimelineThreads: {
    totalNumberOfThreads: total,
    timelineThreads: threads,
  },
});

describe('mergeWschatRefreshedFirstPage', () => {
  it('should put new mail on top and keep the pages loaded further down once each', () => {
    const merged = mergeWschatRefreshedFirstPage(
      result([thread('a'), thread('b'), thread('c'), thread('d')], 4),
      result([thread('new'), thread('c', 'c replied'), thread('a')], 5),
    );

    expect(
      merged.getMyTimelineThreads.timelineThreads.map(({ id }) => id),
    ).toEqual(['new', 'c', 'a', 'b', 'd']);
    expect(merged.getMyTimelineThreads.timelineThreads[1].subject).toBe(
      'c replied',
    );
    expect(merged.getMyTimelineThreads.totalNumberOfThreads).toBe(5);
  });

  it('should take the fresh page when nothing was loaded yet', () => {
    expect(
      mergeWschatRefreshedFirstPage(undefined, result([thread('a')], 1)),
    ).toEqual(result([thread('a')], 1));
  });
});
