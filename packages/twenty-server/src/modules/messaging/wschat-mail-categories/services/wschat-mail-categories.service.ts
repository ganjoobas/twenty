import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { type ImapFlow } from 'imapflow';
import chunk from 'lodash.chunk';
import { isDefined } from 'twenty-shared/utils';
import { In, type Repository } from 'typeorm';

import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { isGmailImapAccount } from 'src/engine/core-modules/messaging/utils/is-gmail-mailbox.util';
import { isWschatMailCategoriesFieldActive } from 'src/engine/core-modules/messaging/utils/is-wschat-mail-categories-field-active.util';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';
import { ImapClientProvider } from 'src/modules/messaging/message-import-manager/drivers/imap/providers/imap-client.provider';
import { isImapMailboxNotFoundError } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/is-imap-mailbox-not-found-error.util';
import { normalizeImapUnicode } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/normalize-imap-unicode.util';
import {
  WSCHAT_MAIL_CATEGORIES_BATCH_SIZE,
  WSCHAT_MAIL_CATEGORIES_WRITE_CHUNK_SIZE,
} from 'src/modules/messaging/wschat-mail-categories/constants/wschat-mail-categories-job.constant';
import { assignWschatMailCategories } from 'src/modules/messaging/wschat-mail-categories/utils/assign-wschat-mail-categories.util';
import {
  groupImapUidsByFolder,
  toImapUidRange,
  type WschatMailAssociationRow,
} from 'src/modules/messaging/wschat-mail-categories/utils/group-imap-uids-by-folder.util';

const EMAIL_ADDRESS_PATTERN = /\S+@\S+/g;

const GMAIL_SEARCH_EXTENSION = 'X-GM-EXT-1';

type FolderSearchOutcome =
  | { kind: 'searched'; uidsByCategory: Map<MyMailCategory, number[]> }
  | { kind: 'gone' }
  | { kind: 'skipped' };

type AssociationRepository = ReturnType<
  WorkspaceOrmManager['getRepositoryWithoutPermissionChecks']
>;

// Gmail's inbox tabs through its IMAP search extension (bridge README, "Mail"). Never throws and never
// touches the mailbox status. Each folder is written as soon as it is searched; what is not written
// stays unchecked (null) for the next sync
@Injectable()
export class WschatMailCategoriesService {
  private readonly logger = new Logger(WschatMailCategoriesService.name);

  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    private readonly imapClientProvider: ImapClientProvider,
    @InjectRepository(MessageChannelEntity)
    private readonly messageChannelRepository: Repository<MessageChannelEntity>,
  ) {}

  async assignCategories({
    workspaceId,
    messageChannelId,
  }: {
    workspaceId: string;
    messageChannelId: string;
  }): Promise<void> {
    try {
      await this.assignCategoriesOrThrow({ workspaceId, messageChannelId });
    } catch (error) {
      this.logSkipped(workspaceId, messageChannelId, error);
    }
  }

  private logSkipped(
    workspaceId: string,
    messageChannelId: string,
    error: { code?: string; name?: string; message?: string },
  ): void {
    const reason =
      `${error?.code ?? error?.name ?? 'Error'}: ${String(error?.message ?? '')}`
        .replace(EMAIL_ADDRESS_PATTERN, '<address>')
        .slice(0, 200);

    this.logger.warn(
      `Workspace ${workspaceId}, message channel ${messageChannelId}: Gmail categories skipped (${reason})`,
    );
  }

  private async assignCategoriesOrThrow({
    workspaceId,
    messageChannelId,
  }: {
    workspaceId: string;
    messageChannelId: string;
  }): Promise<void> {
    if (
      !(await isWschatMailCategoriesFieldActive(
        this.workspaceCacheService,
        workspaceId,
      ))
    ) {
      return;
    }

    const messageChannel = await this.messageChannelRepository.findOne({
      where: { id: messageChannelId, workspaceId },
      relations: { connectedAccount: true },
    });

    if (
      !isDefined(messageChannel?.connectedAccount) ||
      !isGmailImapAccount(messageChannel.connectedAccount)
    ) {
      return;
    }

    const connectedAccountId = messageChannel.connectedAccountId;

    await this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      // A bookkeeping write: no record events for it
      const repository =
        this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
          'messageChannelMessageAssociation',
          { shouldSkipEventEmission: true },
        );

      const rows = await repository
        .createQueryBuilder('association')
        .select('association.id', 'id')
        .addSelect('association.messageExternalId', 'messageExternalId')
        .andWhere('association.messageChannelId = :messageChannelId', {
          messageChannelId,
        })
        .andWhere('"association"."wschatMailCategories" IS NULL')
        .orderBy('association.createdAt', 'DESC')
        .limit(WSCHAT_MAIL_CATEGORIES_BATCH_SIZE)
        .getRawMany<WschatMailAssociationRow>();

      if (rows.length === 0) {
        return;
      }

      const { uidsByFolder, unparsedAssociationIds } =
        groupImapUidsByFolder(rows);
      const write = (
        categoriesByAssociationId: Map<string, MyMailCategory[]>,
      ) =>
        this.writeCategories(
          repository,
          messageChannelId,
          categoriesByAssociationId,
        );

      const unparsedAsChecked = new Map(
        unparsedAssociationIds.map((id) => [id, [] as MyMailCategory[]]),
      );

      if (uidsByFolder.size === 0) {
        await write(unparsedAsChecked);

        return;
      }

      const client =
        await this.imapClientProvider.getClient(connectedAccountId);

      try {
        if (!client.capabilities.has(GMAIL_SEARCH_EXTENSION)) {
          this.logSkipped(workspaceId, messageChannelId, {
            code: 'MissingServerExtension',
          });

          return;
        }

        await write(unparsedAsChecked);

        for (const [folderPath, associationIdsByUid] of uidsByFolder) {
          const outcome = await this.searchFolder(client, folderPath, [
            ...associationIdsByUid.keys(),
          ]);

          if (outcome.kind === 'skipped') {
            continue;
          }

          await write(
            outcome.kind === 'searched'
              ? assignWschatMailCategories({
                  associationIdsByUid,
                  uidsByCategory: outcome.uidsByCategory,
                })
              : new Map(
                  [...associationIdsByUid.values()]
                    .flat()
                    .map((associationId) => [associationId, []]),
                ),
          );
        }
      } finally {
        await this.imapClientProvider.closeClient(client);
      }
    }, buildSystemAuthContext(workspaceId));
  }

  // gone: no such folder on the server, its messages are checked as in no tab. skipped: anything else
  // the folder could not answer, left unchecked for the next run. A connection that is no longer
  // usable stops the run (search() answers false on any failed command, a dropped link included)
  private async searchFolder(
    client: ImapFlow,
    folderPath: string,
    uids: number[],
  ): Promise<FolderSearchOutcome> {
    let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>>;

    try {
      lock = await client.getMailboxLock(
        normalizeImapUnicode(folderPath, client),
      );
    } catch (error) {
      if (isImapMailboxNotFoundError(error)) {
        return { kind: 'gone' };
      }

      if (!client.usable) {
        throw error;
      }

      return { kind: 'skipped' };
    }

    try {
      const uidsByCategory = new Map<MyMailCategory, number[]>();

      for (const category of Object.values(MyMailCategory)) {
        const found = await client.search(
          { gmraw: `category:${category}`, uid: toImapUidRange(uids) },
          { uid: true },
        );

        if (!Array.isArray(found)) {
          if (!client.usable) {
            throw new Error(`Connection lost during the ${category} search`);
          }

          return { kind: 'skipped' };
        }

        uidsByCategory.set(category, found);
      }

      return { kind: 'searched', uidsByCategory };
    } finally {
      lock.release();
    }
  }

  // Grouped by the same list of categories, in chunks under the records API's per-update limit
  private async writeCategories(
    repository: AssociationRepository,
    messageChannelId: string,
    categoriesByAssociationId: Map<string, MyMailCategory[]>,
  ): Promise<void> {
    const associationIdsByCategories = new Map<string, string[]>();

    for (const [associationId, categories] of categoriesByAssociationId) {
      const key = categories.join(',');

      associationIdsByCategories.set(key, [
        ...(associationIdsByCategories.get(key) ?? []),
        associationId,
      ]);
    }

    for (const [key, associationIds] of associationIdsByCategories) {
      for (const associationIdsChunk of chunk(
        associationIds,
        WSCHAT_MAIL_CATEGORIES_WRITE_CHUNK_SIZE,
      )) {
        await repository.update(
          { id: In(associationIdsChunk), messageChannelId },
          { wschatMailCategories: key === '' ? [] : key.split(',') },
        );
      }
    }
  }
}
