import { type ImapFlow } from 'imapflow';

import { ImapSyncService } from 'src/modules/messaging/message-import-manager/drivers/imap/services/imap-sync.service';
import { createSyncCursor } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/create-sync-cursor.util';
import { getImapFirstSyncSinceDate } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/get-imap-first-sync-since-date.util';

const MAILBOX_STATE = { uidValidity: 7, uidNext: 501, maxUid: 500 };
const DAY = 24 * 60 * 60 * 1000;

const buildService = (sinceDays: number | undefined) => {
  const search = jest.fn(async () => [480, 490, 500]);
  const service = new ImapSyncService({
    get: jest.fn(() => sinceDays),
  } as never);

  return { service, search, client: { search } as unknown as ImapFlow };
};

describe('ImapSyncService first-import cut-off (MESSAGING_IMAP_IMPORT_SINCE_DAYS)', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should list only the last N days on the first sync of a folder', async () => {
    const { service, search, client } = buildService(30);

    const { messageUids, cursorFloorUid } = await service.syncFolder(
      client,
      'INBOX',
      null,
      MAILBOX_STATE,
    );

    expect(messageUids).toEqual([480, 490, 500]);
    expect(cursorFloorUid).toBe(500);
    expect(search).toHaveBeenCalledWith(
      { uid: '1:500', since: new Date('2026-11-01T12:00:00Z') },
      { uid: true },
    );
  });

  it('should treat a cursor with nothing imported yet as a first sync', async () => {
    const { service, search, client } = buildService(30);

    await service.syncFolder(
      client,
      'INBOX',
      { highestUid: 0, uidValidity: 7 },
      MAILBOX_STATE,
    );

    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ since: expect.any(Date) }),
      { uid: true },
    );
  });

  it('should move the cursor past the window even when nothing is inside it', async () => {
    const { service, search, client } = buildService(30);

    search.mockResolvedValueOnce([]);

    const first = await service.syncFolder(
      client,
      'INBOX',
      null,
      MAILBOX_STATE,
    );
    const cursor = createSyncCursor(
      first.messageUids,
      null,
      MAILBOX_STATE,
      first.cursorFloorUid,
    );

    expect(cursor.highestUid).toBe(500);

    // The next cycle is an ordinary sync of new mail, not another first sync
    await service.syncFolder(client, 'INBOX', cursor, {
      ...MAILBOX_STATE,
      maxUid: 502,
    });

    expect(search).toHaveBeenLastCalledWith({ uid: '501:502' }, { uid: true });
  });

  it('should never import later an old message with a higher UID the window skipped', async () => {
    const { service, search, client } = buildService(30);

    // 500 is old-dated (moved in): the window returns only 480 and 490
    search.mockResolvedValueOnce([480, 490]);

    const first = await service.syncFolder(
      client,
      'INBOX',
      null,
      MAILBOX_STATE,
    );
    const cursor = createSyncCursor(
      first.messageUids,
      null,
      MAILBOX_STATE,
      first.cursorFloorUid,
    );

    expect(first.messageUids).toEqual([480, 490]);
    expect(cursor.highestUid).toBe(500);

    const next = await service.syncFolder(
      client,
      'INBOX',
      cursor,
      MAILBOX_STATE,
    );

    expect(next.messageUids).toEqual([]);
  });

  it('should leave later syncs unchanged', async () => {
    const { service, search, client } = buildService(30);

    await service.syncFolder(
      client,
      'INBOX',
      { highestUid: 400, uidValidity: 7 },
      MAILBOX_STATE,
    );

    expect(search).toHaveBeenCalledWith({ uid: '401:500' }, { uid: true });
  });

  it.each([0, undefined])(
    'should import the whole history when the setting is %s',
    async (sinceDays) => {
      const { service, search, client } = buildService(sinceDays);

      const result = await service.syncFolder(
        client,
        'INBOX',
        null,
        MAILBOX_STATE,
      );

      expect(search).toHaveBeenCalledWith({ uid: '1:500' }, { uid: true });
      expect(result).toEqual({ messageUids: [480, 490, 500] });
      expect(
        createSyncCursor([480, 490], null, MAILBOX_STATE, result.cursorFloorUid)
          .highestUid,
      ).toBe(490);
    },
  );
});

describe('getImapFirstSyncSinceDate', () => {
  const now = new Date('2026-12-01T12:00:00Z');

  it('should go back whole days', () => {
    expect(getImapFirstSyncSinceDate(7.9, now)).toEqual(
      new Date(now.getTime() - 7 * DAY),
    );
  });

  it.each([0, 0.5, -3, Number.NaN, undefined])(
    'should not cut anything for %s',
    (sinceDays) => {
      expect(getImapFirstSyncSinceDate(sinceDays, now)).toBeUndefined();
    },
  );
});
