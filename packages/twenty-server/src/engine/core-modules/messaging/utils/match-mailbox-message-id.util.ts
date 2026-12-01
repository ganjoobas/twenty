import { isNonEmptyString } from '@sniptt/guards';

// The import stores the Message-ID header as is (`<local@domain>`), or the uid when the header is missing
const REAL_MESSAGE_ID_PATTERN = /^<[^<>\s]+@[^<>\s]+>$/;

export const isRealMessageId = (
  messageId: string | null | undefined,
): messageId is string =>
  isNonEmptyString(messageId) && REAL_MESSAGE_ID_PATTERN.test(messageId.trim());

// Exact equality: a server-side header search matches substrings and may return another message.
// A message without a real Message-ID is never recognised, so never touched in the mailbox
export const isSameMailboxMessage = ({
  storedMessageId,
  serverMessageId,
}: {
  storedMessageId: string | null;
  serverMessageId: string | null | undefined;
}): boolean =>
  isRealMessageId(storedMessageId) &&
  serverMessageId?.trim() === storedMessageId.trim();
