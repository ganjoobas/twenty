import { useState } from 'react';
import { useDebounce } from 'use-debounce';

export const WSCHAT_MAIL_SEARCH_DEBOUNCE_MS = 400;

export const useWschatMailSearch = () => {
  const [inputValue, setInputValue] = useState('');
  const [debouncedValue] = useDebounce(
    inputValue,
    WSCHAT_MAIL_SEARCH_DEBOUNCE_MS,
  );
  const search = debouncedValue.trim();

  return {
    inputValue,
    setInputValue,
    search: search === '' ? null : search,
    isTyping: inputValue !== debouncedValue,
  };
};
