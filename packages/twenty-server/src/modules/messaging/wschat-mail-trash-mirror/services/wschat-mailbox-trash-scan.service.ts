import { Injectable } from '@nestjs/common';

import { type ImapFlow } from 'imapflow';
import chunk from 'lodash.chunk';
import { isDefined } from 'twenty-shared/utils';

import { InjectCacheStorage } from 'src/engine/core-modules/cache-storage/decorators/cache-storage.decorator';
import { CacheStorageService } from 'src/engine/core-modules/cache-storage/services/cache-storage.service';
import { CacheStorageNamespace } from 'src/engine/core-modules/cache-storage/types/cache-storage-namespace.enum';
import { MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import { isMailboxTrashImported } from 'src/engine/core-modules/messaging/utils/is-mailbox-trash-imported.util';
import {
  isRealMessageId,
  isSameMailboxMessage,
} from 'src/engine/core-modules/messaging/utils/match-mailbox-message-id.util';
import { writeOwnAssociations } from 'src/engine/core-modules/messaging/utils/write-own-associations.util';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { MessageDirection } from 'src/modules/messaging/common/enums/message-direction.enum';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';
import { parseMessageId } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/parse-message-id.util';
import {
  WSCHAT_MAIL_TRASH_MIRROR_BATCH_SIZE,
  WSCHAT_MAIL_TRASH_MIRROR_CHUNK_SIZE,
} from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';
import {
  findGoneFromMailbox,
  type TrashedCandidate,
} from 'src/modules/messaging/wschat-mail-trash-mirror/utils/find-gone-from-mailbox.util';
import { findLiveAssociationsByHeaderMessageId } from 'src/modules/messaging/wschat-mail-trash-mirror/utils/find-live-associations-by-header-message-id.util';
import { listMailboxSearchFolders } from 'src/modules/messaging/wschat-mail-trash-mirror/utils/list-mailbox-search-folders.util';
import {
  readWschatMailTrashCursor,
  writeWschatMailTrashCursor,
} from 'src/modules/messaging/wschat-mail-trash-mirror/utils/wschat-mail-trash-cursor.util';

type AssociationRepository =
  WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>;

export type WschatMailTrashRepositories = {
  repository: AssociationRepository;
  bookkeepingRepository: AssociationRepository;
};

type ChunkContext = {
  client: ImapFlow;
  trashPath: string;
  searchFolderPaths: string[];
  messageChannelId: string;
  repositories: WschatMailTrashRepositories;
};

// Mirrors deletions made in the mail app (bridge README, "Deleted in the mail app"): reads only the new
// messages of the mailbox trash and never changes the mailbox. Throws when the link or the trash fails,
// and the cursor never passes what was not handled; a folder that cannot answer only keeps its messages
@Injectable()
export class WschatMailboxTrashScanService {
  constructor(
    private readonly myMailboxTrashService: MyMailboxTrashService,
    @InjectCacheStorage(CacheStorageNamespace.ModuleMessaging)
    private readonly cacheStorage: CacheStorageService,
  ) {}

  async scan({
    workspaceId,
    messageChannelId,
    connectedAccountId,
    importedFolderExternalIds,
    repositories,
  }: {
    workspaceId: string;
    messageChannelId: string;
    connectedAccountId: string;
    importedFolderExternalIds: string[];
    repositories: WschatMailTrashRepositories;
  }): Promise<void> {
    const sessions = this.myMailboxTrashService.createSessions();

    try {
      // Null: the connection failed, already logged by the sessions
      const session = await sessions.get(connectedAccountId);

      if (!isDefined(session)) {
        return;
      }

      const trashPath = await this.myMailboxTrashService.getTrashPath(session);

      if (
        !isDefined(trashPath) ||
        isMailboxTrashImported({
          importedFolderExternalIds,
          trashPath,
          client: session.client,
        })
      ) {
        return;
      }

      const { client } = session;
      const status = await client.status(trashPath, {
        uidValidity: true,
        uidNext: true,
      });

      if (!isDefined(status.uidValidity)) {
        throw new Error('The trash status has no UIDVALIDITY');
      }

      const target = { workspaceId, messageChannelId };
      const uidValidity = String(status.uidValidity);
      const cursor = await readWschatMailTrashCursor(this.cacheStorage, target);
      const fromUid =
        cursor?.uidValidity === uidValidity ? cursor.highestUid : 0;
      const lastTrashUid = isDefined(status.uidNext)
        ? status.uidNext - 1
        : null;

      if (isDefined(lastTrashUid) && lastTrashUid <= fromUid) {
        return;
      }

      const newUids = await this.myMailboxTrashService.withMailbox(
        client,
        trashPath,
        () => this.searchUidsAfter(client, fromUid),
      );
      const batch = newUids.slice(0, WSCHAT_MAIL_TRASH_MIRROR_BATCH_SIZE);
      const saveCursor = (highestUid: number) =>
        writeWschatMailTrashCursor(this.cacheStorage, target, {
          uidValidity,
          highestUid,
        });
      let savedUid = fromUid;

      const searchFolderPaths = await listMailboxSearchFolders(
        client,
        trashPath,
      );

      for (const uids of chunk(batch, WSCHAT_MAIL_TRASH_MIRROR_CHUNK_SIZE)) {
        await this.mirrorChunk(uids, {
          client,
          trashPath,
          searchFolderPaths,
          messageChannelId,
          repositories,
        });
        savedUid = uids[uids.length - 1];
        await saveCursor(savedUid);
      }

      // All new uids read: uids already expunged from the trash are not asked about again
      if (
        newUids.length === batch.length &&
        isDefined(lastTrashUid) &&
        lastTrashUid > savedUid
      ) {
        await saveCursor(lastTrashUid);
      }
    } finally {
      await sessions.closeAll();
    }
  }

  // "N:*" also answers the highest uid when it is below N
  private async searchUidsAfter(
    client: ImapFlow,
    fromUid: number,
  ): Promise<number[]> {
    const found = await client.search(
      { uid: `${fromUid + 1}:*` },
      { uid: true },
    );

    if (!Array.isArray(found) || !client.usable) {
      throw new Error('Trash search failed');
    }

    return found
      .filter((uid) => uid > fromUid)
      .sort((first, second) => first - second);
  }

  private async mirrorChunk(
    uids: number[],
    context: ChunkContext,
  ): Promise<void> {
    const {
      client,
      trashPath,
      searchFolderPaths,
      messageChannelId,
      repositories,
    } = context;
    const messageIdByTrashUid = await this.myMailboxTrashService.withMailbox(
      client,
      trashPath,
      () => this.readRealMessageIds(client, uids),
    );
    const associations = await findLiveAssociationsByHeaderMessageId(
      repositories.repository,
      {
        messageChannelId,
        headerMessageIds: [...new Set(messageIdByTrashUid.values())],
      },
    );
    const candidates: TrashedCandidate[] = [];

    for (const association of associations) {
      const matches = [...messageIdByTrashUid].filter(([, serverMessageId]) =>
        isSameMailboxMessage({
          storedMessageId: association.headerMessageId,
          serverMessageId,
        }),
      );

      if (matches.length === 0) {
        continue;
      }

      candidates.push({
        association,
        headerMessageId: matches[0][1],
        place: isDefined(association.messageExternalId)
          ? parseMessageId(association.messageExternalId)
          : null,
        trashUid: Math.max(...matches.map(([trashUid]) => trashUid)),
      });
    }

    await this.markTrashed(
      await findGoneFromMailbox({
        client,
        myMailboxTrashService: this.myMailboxTrashService,
        candidates,
        trashPath,
        searchFolderPaths,
      }),
      context,
    );
  }

  private async readRealMessageIds(
    client: ImapFlow,
    uids: number[],
  ): Promise<Map<number, string>> {
    const messageIdByUid = new Map<number, string>();

    for await (const fetched of client.fetch(
      uids.join(','),
      { uid: true, envelope: true },
      { uid: true },
    )) {
      const messageId = fetched.envelope?.messageId;

      if (isRealMessageId(messageId)) {
        messageIdByUid.set(fetched.uid, messageId.trim());
      }
    }

    // A closed link answers an empty fetch: the chunk would look empty and the cursor would pass it
    if (!client.usable) {
      throw new Error('Connection lost while reading the trash');
    }

    return messageIdByUid;
  }

  // As «И в почтовом ящике» leaves it, so «Восстановить» moves it back. Labels already kept by an
  // interrupted deletion stay; otherwise they are lost with the deletion and an incoming one goes to the inbox
  private async markTrashed(
    trashed: TrashedCandidate[],
    { trashPath, messageChannelId, repositories }: ChunkContext,
  ): Promise<void> {
    const messageChannelIds = [messageChannelId];

    for (const { association, trashUid } of trashed) {
      await writeOwnAssociations(repositories.bookkeepingRepository, {
        associationIds: [association.id],
        messageChannelIds,
        write: {
          kind: 'update',
          values: {
            ...(isDefined(association.trashLabels)
              ? {}
              : {
                  wschatMailTrashLabels:
                    association.direction === MessageDirection.INCOMING
                      ? ['\\Inbox']
                      : [],
                }),
            wschatMailTrashExternalId: `${trashPath}:${trashUid}`,
          },
        },
      });
    }

    await writeOwnAssociations(repositories.repository, {
      associationIds: trashed.map(({ association }) => association.id),
      messageChannelIds,
      write: { kind: 'soft-delete' },
    });
  }
}
