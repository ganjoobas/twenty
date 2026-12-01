import { useEffect } from 'react';

export const WSCHAT_MAIL_REFRESH_INTERVAL_MS = 60_000;

// While the page is mounted: on window focus and a minute after the last change, unless hidden or paused
export const useWschatMailRefresh = ({
  refresh,
  isPaused,
}: {
  refresh: () => void;
  isPaused: boolean;
}) => {
  // Subscribing to window and timer events has no React event to hang on
  useEffect(() => {
    if (isPaused) {
      return;
    }

    const refreshIfVisible = () => {
      if (!document.hidden) {
        refresh();
      }
    };
    const interval = window.setInterval(
      refreshIfVisible,
      WSCHAT_MAIL_REFRESH_INTERVAL_MS,
    );

    window.addEventListener('focus', refreshIfVisible);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshIfVisible);
    };
  }, [refresh, isPaused]);
};
