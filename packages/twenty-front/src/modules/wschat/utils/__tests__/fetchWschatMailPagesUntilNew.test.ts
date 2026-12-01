import {
  fetchWschatMailPagesUntilNew,
  WSCHAT_MAIL_MAX_PAGES_PER_LOAD,
} from '@/wschat/utils/fetchWschatMailPagesUntilNew';

const threads = (...ids: string[]) => ids.map((id) => ({ id }));

describe('fetchWschatMailPagesUntilNew', () => {
  it('should stop at the next page when it brings new threads', async () => {
    const fetchPage = jest.fn(async () => threads('c', 'd'));

    expect(
      await fetchWschatMailPagesUntilNew({
        nextPage: 2,
        pageSize: 2,
        knownIds: new Set(['a', 'b']),
        fetchPage,
      }),
    ).toEqual({ lastFetchedPage: 2, isExhausted: false });
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('should go on past a page of threads already shown (new mail shifted the offsets)', async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce(threads('a', 'b'))
      .mockResolvedValueOnce(threads('b', 'c'));

    expect(
      await fetchWschatMailPagesUntilNew({
        nextPage: 2,
        pageSize: 2,
        knownIds: new Set(['a', 'b']),
        fetchPage,
      }),
    ).toEqual({ lastFetchedPage: 3, isExhausted: false });
    expect(fetchPage.mock.calls).toEqual([[2], [3]]);
  });

  it('should end the list on a short page, even when the total promised more', async () => {
    const fetchPage = jest.fn().mockResolvedValueOnce(threads('a'));

    expect(
      await fetchWschatMailPagesUntilNew({
        nextPage: 4,
        pageSize: 20,
        knownIds: new Set(['a']),
        fetchPage,
      }),
    ).toEqual({ lastFetchedPage: 4, isExhausted: true });
  });

  it('should give up after a bounded number of pages and resume after them next time', async () => {
    const fetchPage = jest.fn(async () => threads('a', 'b'));

    expect(
      await fetchWschatMailPagesUntilNew({
        nextPage: 2,
        pageSize: 2,
        knownIds: new Set(['a', 'b']),
        fetchPage,
      }),
    ).toEqual({
      lastFetchedPage: 1 + WSCHAT_MAIL_MAX_PAGES_PER_LOAD,
      isExhausted: false,
    });
    expect(fetchPage).toHaveBeenCalledTimes(WSCHAT_MAIL_MAX_PAGES_PER_LOAD);
  });
});
