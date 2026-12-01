import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { msg } from '@lingui/core/macro';
import {
  ConnectedAccountProvider,
  MessageFolderImportPolicy,
} from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';
import { In, Repository } from 'typeorm';

import { UserInputError } from 'src/engine/core-modules/graphql/utils/graphql-errors.util';
import {
  type MyMailThreadChangeDTO,
  MyMailThreadChangeOutcome,
} from 'src/engine/core-modules/messaging/dtos/my-mail-thread-change.dto';
import { MyMailboxThreadDeleteService } from 'src/engine/core-modules/messaging/services/my-mailbox-thread-delete.service';
import { MyMailboxTrashService } from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import {
  MyTimelineThreadsService,
  type OwnMailChannels,
} from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import {
  findOwnThreadAssociations,
  groupByThread,
} from 'src/engine/core-modules/messaging/utils/find-own-thread-associations.util';
import { isWschatMailTrashFieldsActive } from 'src/engine/core-modules/messaging/utils/is-wschat-mail-categories-field-active.util';
import { writeOwnAssociations } from 'src/engine/core-modules/messaging/utils/write-own-associations.util';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { MessageFolderEntity } from 'src/engine/metadata-modules/message-folder/entities/message-folder.entity';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { InjectWorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/inject-workspace-scoped-repository.decorator';
import { WorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/workspace-scoped-repository';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';

// «Удалить» in «Почта» (bridge README, "Mail"): the caller's own links to the thread's messages go to
// the CRM trash; the thread and its messages stay, so a colleague who has them in his mailbox keeps them
@Injectable()
export class MyMailThreadsDeleteService {
  private readonly logger = new Logger(MyMailThreadsDeleteService.name);

  constructor(
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly myTimelineThreadsService: MyTimelineThreadsService,
    private readonly myMailboxTrashService: MyMailboxTrashService,
    private readonly myMailboxThreadDeleteService: MyMailboxThreadDeleteService,
    @InjectWorkspaceScopedRepository(MessageFolderEntity)
    private readonly messageFolderRepository: WorkspaceScopedRepository<MessageFolderEntity>,
    @InjectRepository(MessageChannelEntity)
    private readonly messageChannelRepository: Repository<MessageChannelEntity>,
  ) {}

  async deleteThreads({
    userWorkspaceId,
    workspaceId,
    messageThreadIds,
    alsoInMailbox,
  }: {
    userWorkspaceId: string;
    workspaceId: string;
    messageThreadIds: string[];
    alsoInMailbox: boolean;
  }): Promise<MyMailThreadChangeDTO[]> {
    if (
      alsoInMailbox &&
      !(await isWschatMailTrashFieldsActive(
        this.workspaceCacheService,
        workspaceId,
      ))
    ) {
      throw new UserInputError(
        'Deleting in the mailbox is not available in this workspace yet',
        {
          userFriendlyMessage: msg`Deleting in the mailbox is not available yet.`,
        },
      );
    }

    const ownMailChannels =
      await this.myTimelineThreadsService.findOwnMailChannels({
        userWorkspaceId,
        workspaceId,
      });

    if (ownMailChannels.messageChannelIds.length === 0) {
      return [];
    }

    const importedFolderExternalIds = alsoInMailbox
      ? await this.findImportedFolderExternalIds(workspaceId, ownMailChannels)
      : new Map<string, string[]>();

    return this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      const repository =
        this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
          'messageChannelMessageAssociation',
        );
      const context = {
        ownMailChannels,
        importedFolderExternalIds,
        sessions: this.myMailboxTrashService.createSessions(),
        repository,
        // A bookkeeping write: no record events for it
        bookkeepingRepository:
          this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
            'messageChannelMessageAssociation',
            { shouldSkipEventEmission: true },
          ),
      };
      const associationsByThread = groupByThread(
        await findOwnThreadAssociations(repository, {
          messageThreadIds,
          messageChannelIds: ownMailChannels.messageChannelIds,
          associationState: 'live',
          withTrashFields: alsoInMailbox,
        }),
      );
      const changes: MyMailThreadChangeDTO[] = [];

      try {
        for (const messageThreadId of new Set(messageThreadIds)) {
          const associations = associationsByThread.get(messageThreadId);

          if (!isDefined(associations)) {
            continue;
          }

          try {
            if (alsoInMailbox) {
              changes.push(
                await this.myMailboxThreadDeleteService.deleteThread({
                  messageThreadId,
                  associations,
                  context,
                }),
              );
              continue;
            }

            await writeOwnAssociations(repository, {
              associationIds: associations.map(({ id }) => id),
              messageChannelIds: ownMailChannels.messageChannelIds,
              write: { kind: 'soft-delete' },
            });
            changes.push({
              messageThreadId,
              outcome: MyMailThreadChangeOutcome.DONE,
              reason: null,
            });
          } catch (error) {
            this.logger.warn(
              `«Почта» delete of thread ${messageThreadId} failed: ${error?.name ?? 'Error'}`,
            );
            changes.push({
              messageThreadId,
              outcome: MyMailThreadChangeOutcome.FAILED,
              reason: null,
            });
          }
        }
      } finally {
        await context.sessions.closeAll();
      }

      return changes;
    }, buildSystemAuthContext(workspaceId));
  }

  // Folders the import reads, per own IMAP mailbox: a trash among them would bring moved mail back
  private async findImportedFolderExternalIds(
    workspaceId: string,
    ownMailChannels: OwnMailChannels,
  ): Promise<Map<string, string[]>> {
    const imapChannelIds = ownMailChannels.messageChannelIds.filter(
      (messageChannelId) =>
        ownMailChannels.channelByMessageChannelId.get(messageChannelId)
          ?.provider === ConnectedAccountProvider.IMAP_SMTP_CALDAV,
    );

    if (imapChannelIds.length === 0) {
      return new Map();
    }

    const [channels, folders] = await Promise.all([
      this.messageChannelRepository.find({
        where: { workspaceId, id: In(imapChannelIds) },
        select: { id: true, messageFolderImportPolicy: true },
      }),
      this.messageFolderRepository.find(workspaceId, {
        where: { messageChannelId: In(imapChannelIds) },
        select: { messageChannelId: true, externalId: true, isSynced: true },
      }),
    ]);
    // As the IMAP import picks its folders: all of them, or only the selected ones
    const readsOnlySelected = new Set(
      channels
        .filter(
          ({ messageFolderImportPolicy }) =>
            messageFolderImportPolicy ===
            MessageFolderImportPolicy.SELECTED_FOLDERS,
        )
        .map(({ id }) => id),
    );
    const externalIdsByChannel = new Map<string, string[]>();

    for (const { messageChannelId, externalId, isSynced } of folders) {
      const isRead = !readsOnlySelected.has(messageChannelId) || isSynced;

      if (isDefined(externalId) && isRead) {
        externalIdsByChannel.set(messageChannelId, [
          ...(externalIdsByChannel.get(messageChannelId) ?? []),
          externalId,
        ]);
      }
    }

    return externalIdsByChannel;
  }
}
