import { renderHook } from '@testing-library/react';

import {
  useWschatMailRefresh,
  WSCHAT_MAIL_REFRESH_INTERVAL_MS,
} from '@/wschat/hooks/useWschatMailRefresh';

const setHidden = (hidden: boolean) =>
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });

describe('useWschatMailRefresh', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setHidden(false);
  });
  afterEach(() => jest.useRealTimers());

  it('should refresh every minute and when the window gets focus', () => {
    const refresh = jest.fn();

    renderHook(() => useWschatMailRefresh({ refresh, isPaused: false }));

    jest.advanceTimersByTime(WSCHAT_MAIL_REFRESH_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('should not refresh while hidden or while a search is being typed', () => {
    const refresh = jest.fn();
    const { rerender } = renderHook(
      ({ isPaused }) => useWschatMailRefresh({ refresh, isPaused }),
      { initialProps: { isPaused: true } },
    );

    jest.advanceTimersByTime(WSCHAT_MAIL_REFRESH_INTERVAL_MS);
    rerender({ isPaused: false });
    setHidden(true);
    jest.advanceTimersByTime(WSCHAT_MAIL_REFRESH_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));

    expect(refresh).not.toHaveBeenCalled();
  });

  it('should stop once the page is left', () => {
    const refresh = jest.fn();
    const { unmount } = renderHook(() =>
      useWschatMailRefresh({ refresh, isPaused: false }),
    );

    unmount();
    jest.advanceTimersByTime(WSCHAT_MAIL_REFRESH_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));

    expect(refresh).not.toHaveBeenCalled();
  });
});
