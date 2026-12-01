import { useState } from 'react';
import { useDebounce } from 'use-debounce';

export const WSCHAT_MAIL_SEARCH_DEBOUNCE_MS = 400;
// The server refuses a longer search (TIMELINE_THREADS_SEARCH_INPUT_MAX_LENGTH) and reads only five words
const WSCHAT_MAIL_SEARCH_MAX_LENGTH = 200;

export const useWschatMailSearch = () => {
  const [inputValue, setInputValue] = useState('');
  const [debouncedValue] = useDebounce(
    inputValue,
    WSCHAT_MAIL_SEARCH_DEBOUNCE_MS,
  );
  const search = debouncedValue.trim().slice(0, WSCHAT_MAIL_SEARCH_MAX_LENGTH);

  return {
    inputValue,
    setInputValue,
    search: search === '' ? null : search,
    isTyping: inputValue !== debouncedValue,
  };
};
