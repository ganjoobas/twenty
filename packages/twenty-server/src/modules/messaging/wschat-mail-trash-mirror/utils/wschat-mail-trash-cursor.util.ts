import { type CacheStorageService } from 'src/engine/core-modules/cache-storage/services/cache-storage.service';
import { WSCHAT_MAIL_TRASH_CURSOR_TTL_MS } from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';

// uidValidity is a bigint in imapflow, kept as text so the cache can serialise it
export type WschatMailTrashCursor = { uidValidity: string; highestUid: number };

type CursorTarget = { workspaceId: string; messageChannelId: string };

const cursorKey = ({ workspaceId, messageChannelId }: CursorTarget) =>
  `wschat-mail-trash-cursor:${workspaceId}:${messageChannelId}`;

export const readWschatMailTrashCursor = (
  cacheStorage: CacheStorageService,
  target: CursorTarget,
): Promise<WschatMailTrashCursor | undefined> =>
  cacheStorage.get<WschatMailTrashCursor>(cursorKey(target));

export const writeWschatMailTrashCursor = (
  cacheStorage: CacheStorageService,
  target: CursorTarget,
  cursor: WschatMailTrashCursor,
): Promise<void> =>
  cacheStorage.set(cursorKey(target), cursor, WSCHAT_MAIL_TRASH_CURSOR_TTL_MS);
