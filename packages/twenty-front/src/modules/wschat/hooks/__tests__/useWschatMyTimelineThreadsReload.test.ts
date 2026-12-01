import { act, renderHook } from '@testing-library/react';

import { WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME } from '@/wschat/constants/WschatMailChangedBrowserEventName';
import { useWschatMyTimelineThreads } from '@/wschat/hooks/useWschatMyTimelineThreads';

const mockRefetch = jest.fn();

jest.mock('@/object-metadata/hooks/useApolloCoreClient', () => ({
  useApolloCoreClient: () => ({}),
}));

jest.mock('@apollo/client/react', () => ({
  useQuery: () => ({
    data: {
      getMyTimelineThreads: { totalNumberOfThreads: 0, timelineThreads: [] },
    },
    loading: false,
    error: undefined,
    fetchMore: jest.fn(),
    refetch: mockRefetch,
    updateQuery: jest.fn(),
  }),
}));

describe('useWschatMyTimelineThreads after a delete or restore', () => {
  it('should load the list again from its first page', async () => {
    renderHook(() =>
      useWschatMyTimelineThreads({ box: 'TRASH', search: null, label: null }),
    );

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME),
      );
    });

    expect(mockRefetch).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, box: 'TRASH' }),
    );
  });
});
