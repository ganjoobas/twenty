export const WSCHAT_MAIL_MAX_PAGES_PER_LOAD = 5;

// Fetches the next pages until one brings a thread not shown yet: new mail shifts offsets, so a page can
// hold only threads already listed, and the loader would not fire again for it. A short page ends the list
export const fetchWschatMailPagesUntilNew = async ({
  nextPage,
  pageSize,
  knownIds,
  fetchPage,
}: {
  nextPage: number;
  pageSize: number;
  knownIds: Set<string>;
  fetchPage: (page: number) => Promise<{ id: string }[]>;
}): Promise<{ lastFetchedPage: number; isExhausted: boolean }> => {
  let page = nextPage;

  for (
    let attempt = 1;
    attempt <= WSCHAT_MAIL_MAX_PAGES_PER_LOAD;
    attempt++, page++
  ) {
    const threads = await fetchPage(page);
    const isExhausted = threads.length < pageSize;

    if (isExhausted || threads.some(({ id }) => !knownIds.has(id))) {
      return { lastFetchedPage: page, isExhausted };
    }
  }

  return { lastFetchedPage: page - 1, isExhausted: false };
};
