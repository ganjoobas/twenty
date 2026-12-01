import {
  isRealMessageId,
  isSameMailboxMessage,
} from 'src/engine/core-modules/messaging/utils/match-mailbox-message-id.util';

describe('isRealMessageId', () => {
  it.each([
    ['<one@example.com>', true],
    ['  <one@example.com> ', true],
    ['17', false],
    ['<no-at-sign>', false],
    ['one@example.com', false],
    [null, false],
  ])('%s is a real Message-ID: %s', (messageId, expected) => {
    expect(isRealMessageId(messageId)).toBe(expected);
  });
});

describe('isSameMailboxMessage', () => {
  it('should take only the exact Message-ID, never one that merely contains it', () => {
    expect(
      isSameMailboxMessage({
        storedMessageId: '<one@example.com>',
        serverMessageId: '<one@example.com>',
      }),
    ).toBe(true);
    expect(
      isSameMailboxMessage({
        storedMessageId: '<one@example.com>',
        serverMessageId: '<xone@example.com.evil>',
      }),
    ).toBe(false);
  });

  it('should never recognise a message without a real Message-ID', () => {
    expect(
      isSameMailboxMessage({
        storedMessageId: '17',
        serverMessageId: undefined,
      }),
    ).toBe(false);
    expect(
      isSameMailboxMessage({ storedMessageId: '17', serverMessageId: '17' }),
    ).toBe(false);
  });
});
