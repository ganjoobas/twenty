import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { isDefined } from 'twenty-shared/utils';
import { In, type Repository } from 'typeorm';

import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { type MyMailLabelsDTO } from 'src/engine/core-modules/messaging/dtos/my-mail-labels.dto';
import { type MyTimelineThreadsLabelFilter } from 'src/engine/core-modules/messaging/utils/apply-my-timeline-threads-label-condition.util';
import { isGmailMailbox } from 'src/engine/core-modules/messaging/utils/is-gmail-mailbox.util';
import { isWschatMailCategoriesFieldActive } from 'src/engine/core-modules/messaging/utils/is-wschat-mail-categories-field-active.util';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { MessageFolderEntity } from 'src/engine/metadata-modules/message-folder/entities/message-folder.entity';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { InjectWorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/inject-workspace-scoped-repository.decorator';
import { WorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/workspace-scoped-repository';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { type MessageChannelMessageAssociationMessageFolderWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association-message-folder.workspace-entity';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

const CATEGORY_COLUMN = '"association"."wschatMailCategories"';

// Gmail categories and the folders of other mailboxes (bridge README, "Mail"); every query is limited
// to `messageChannelIds`, which the caller has already narrowed to the viewer's own mailboxes
@Injectable()
export class MyTimelineThreadsLabelService {
  constructor(
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    private readonly workspaceCacheService: WorkspaceCacheService,
    @InjectRepository(MessageChannelEntity)
    private readonly messageChannelRepository: Repository<MessageChannelEntity>,
    @InjectWorkspaceScopedRepository(MessageFolderEntity)
    private readonly messageFolderRepository: WorkspaceScopedRepository<MessageFolderEntity>,
  ) {}

  async resolveFilter({
    workspaceId,
    messageChannelIds,
    category,
    folderName,
  }: {
    workspaceId: string;
    messageChannelIds: string[];
    category?: MyMailCategory | null;
    folderName?: string | null;
  }): Promise<MyTimelineThreadsLabelFilter | null> {
    if (isDefined(category)) {
      if (
        await isWschatMailCategoriesFieldActive(
          this.workspaceCacheService,
          workspaceId,
        )
      ) {
        return { kind: 'category', category };
      }

      // Nothing is checked yet, so all mail is «Несортированные»
      return category === MyMailCategory.PRIMARY ? null : { kind: 'nothing' };
    }

    if (!isDefined(folderName)) {
      return null;
    }

    const folders = await this.findFoldersOfOtherMailboxes({
      workspaceId,
      messageChannelIds,
      folderName,
    });

    return folders.length > 0
      ? { kind: 'folders', messageFolderIds: folders.map(({ id }) => id) }
      : { kind: 'nothing' };
  }

  async getLabels({
    workspaceId,
    messageChannelIds,
  }: {
    workspaceId: string;
    messageChannelIds: string[];
  }): Promise<MyMailLabelsDTO> {
    if (messageChannelIds.length === 0) {
      return { categories: [], folderNames: [] };
    }

    const [isCategoriesFieldActive, folders] = await Promise.all([
      isWschatMailCategoriesFieldActive(
        this.workspaceCacheService,
        workspaceId,
      ),
      this.findFoldersOfOtherMailboxes({ workspaceId, messageChannelIds }),
    ]);

    return this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      const [categories, folderNames] = await Promise.all([
        isCategoriesFieldActive
          ? this.findCategories(messageChannelIds)
          : Promise.resolve([]),
        this.findFolderNamesWithIncomingMail(messageChannelIds, folders),
      ]);

      return { categories, folderNames };
    }, buildSystemAuthContext(workspaceId));
  }

  private async findCategories(
    messageChannelIds: string[],
  ): Promise<MyMailCategory[]> {
    const repository =
      this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
        'messageChannelMessageAssociation',
      );

    const categories = Object.values(MyMailCategory);
    // One pass over the own incoming mail: a bool_or per category
    const queryBuilder = repository
      .createQueryBuilder('association')
      .select(
        `bool_or(${CATEGORY_COLUMN} @> ARRAY[CAST(:category0 AS text)])`,
        categories[0],
      );

    categories.slice(1).forEach((category, index) => {
      queryBuilder.addSelect(
        `bool_or(${CATEGORY_COLUMN} @> ARRAY[CAST(:category${index + 1} AS text)])`,
        category,
      );
    });

    const row = await queryBuilder
      .setParameters(
        Object.fromEntries(
          categories.map((category, index) => [`category${index}`, category]),
        ),
      )
      .andWhere('association.messageChannelId IN (:...ownChannelIds)', {
        ownChannelIds: messageChannelIds,
      })
      .andWhere('association.direction = :direction', {
        direction: 'INCOMING',
      })
      .andWhere(`cardinality(${CATEGORY_COLUMN}) > 0`)
      .getRawOne<Partial<Record<MyMailCategory, boolean | null>>>();
    const found = categories.filter((category) => row?.[category] === true);

    return found.length === 0
      ? []
      : [
          MyMailCategory.PRIMARY,
          ...found.filter((category) => category !== MyMailCategory.PRIMARY),
        ];
  }

  private async findFolderNamesWithIncomingMail(
    messageChannelIds: string[],
    folders: Pick<MessageFolderEntity, 'id' | 'name'>[],
  ): Promise<string[]> {
    if (folders.length === 0) {
      return [];
    }

    const rows = await this.workspaceOrmManager
      .getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationMessageFolderWorkspaceEntity>(
        'messageChannelMessageAssociationMessageFolder',
      )
      .createQueryBuilder('folderLink')
      .select('folderLink.messageFolderId', 'messageFolderId')
      .innerJoin(
        'folderLink.messageChannelMessageAssociation',
        'folderAssociation',
      )
      .andWhere('folderLink.messageFolderId IN (:...folderIds)', {
        folderIds: folders.map(({ id }) => id),
      })
      .andWhere('folderAssociation.messageChannelId IN (:...ownChannelIds)', {
        ownChannelIds: messageChannelIds,
      })
      .andWhere('folderAssociation.direction = :direction', {
        direction: 'INCOMING',
      })
      .groupBy('folderLink.messageFolderId')
      .getRawMany<{ messageFolderId: string }>();
    const folderIdsWithMail = new Set(
      rows.map(({ messageFolderId }) => messageFolderId),
    );

    return [
      ...new Set(
        folders
          .filter(({ id }) => folderIdsWithMail.has(id))
          .map(({ name }) => name)
          .filter(isDefined),
      ),
    ].sort((first, second) => first.localeCompare(second));
  }

  // Gmail shows one message in several folders, so its mailboxes are sorted by category instead
  private async findFoldersOfOtherMailboxes({
    workspaceId,
    messageChannelIds,
    folderName,
  }: {
    workspaceId: string;
    messageChannelIds: string[];
    folderName?: string;
  }): Promise<Pick<MessageFolderEntity, 'id' | 'name'>[]> {
    const messageChannels = await this.messageChannelRepository.find({
      where: { workspaceId, id: In(messageChannelIds) },
      relations: { connectedAccount: true },
    });
    const otherMailboxChannelIds = messageChannels
      .filter(
        ({ connectedAccount }) =>
          isDefined(connectedAccount) && !isGmailMailbox(connectedAccount),
      )
      .map(({ id }) => id);

    if (otherMailboxChannelIds.length === 0) {
      return [];
    }

    return this.messageFolderRepository.find(workspaceId, {
      where: {
        messageChannelId: In(otherMailboxChannelIds),
        ...(isDefined(folderName) ? { name: folderName } : {}),
      },
      select: { id: true, name: true },
    });
  }
}
