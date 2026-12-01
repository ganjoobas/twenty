import { type ImapFlow } from 'imapflow';

import { ImapSyncService } from 'src/modules/messaging/message-import-manager/drivers/imap/services/imap-sync.service';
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

    const { messageUids } = await service.syncFolder(
      client,
      'INBOX',
      null,
      MAILBOX_STATE,
    );

    expect(messageUids).toEqual([480, 490, 500]);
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

      await service.syncFolder(client, 'INBOX', null, MAILBOX_STATE);

      expect(search).toHaveBeenCalledWith({ uid: '1:500' }, { uid: true });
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
