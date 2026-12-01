const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

// MESSAGING_IMAP_IMPORT_SINCE_DAYS: no positive whole number of days means the whole history
export const getImapFirstSyncSinceDate = (
  sinceDays: number | undefined,
  now: Date = new Date(),
): Date | undefined => {
  if (!Number.isFinite(sinceDays) || (sinceDays ?? 0) < 1) {
    return undefined;
  }

  return new Date(
    now.getTime() - Math.floor(sinceDays ?? 0) * DAY_IN_MILLISECONDS,
  );
};
