import { act, renderHook } from '@testing-library/react';

import {
  useWschatMailSearch,
  WSCHAT_MAIL_SEARCH_DEBOUNCE_MS,
} from '@/wschat/hooks/useWschatMailSearch';

describe('useWschatMailSearch', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('should search only after typing stops, trimmed', () => {
    const { result } = renderHook(() => useWschatMailSearch());

    act(() => result.current.setInputValue('  invoice '));

    expect(result.current.search).toBeNull();
    expect(result.current.isTyping).toBe(true);

    act(() => jest.advanceTimersByTime(WSCHAT_MAIL_SEARCH_DEBOUNCE_MS));

    expect(result.current.search).toBe('invoice');
    expect(result.current.isTyping).toBe(false);
  });

  it('should send no more than the server accepts', () => {
    const { result } = renderHook(() => useWschatMailSearch());

    act(() => result.current.setInputValue('a'.repeat(250)));
    act(() => jest.advanceTimersByTime(WSCHAT_MAIL_SEARCH_DEBOUNCE_MS));

    expect(result.current.search).toHaveLength(200);
  });

  it('should go back to the plain list once cleared', () => {
    const { result } = renderHook(() => useWschatMailSearch());

    act(() => result.current.setInputValue('anna'));
    act(() => jest.advanceTimersByTime(WSCHAT_MAIL_SEARCH_DEBOUNCE_MS));
    act(() => result.current.setInputValue('   '));
    act(() => jest.advanceTimersByTime(WSCHAT_MAIL_SEARCH_DEBOUNCE_MS));

    expect(result.current.search).toBeNull();
  });
});
