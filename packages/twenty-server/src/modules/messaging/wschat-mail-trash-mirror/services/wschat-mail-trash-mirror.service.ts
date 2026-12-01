import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { ConnectedAccountProvider } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';
import { Repository } from 'typeorm';

import { findImportedFolderExternalIds } from 'src/engine/core-modules/messaging/utils/find-imported-folder-external-ids.util';
import { formatMailFailureReason } from 'src/engine/core-modules/messaging/utils/format-mail-failure-reason.util';
import { isWschatMailTrashFieldsActive } from 'src/engine/core-modules/messaging/utils/is-wschat-mail-categories-field-active.util';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { MessageFolderEntity } from 'src/engine/metadata-modules/message-folder/entities/message-folder.entity';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { InjectWorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/inject-workspace-scoped-repository.decorator';
import { WorkspaceScopedRepository } from 'src/engine/twenty-orm/workspace-scoped-repository/workspace-scoped-repository';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';
import { type WschatMailTrashMirrorJobData } from 'src/modules/messaging/wschat-mail-trash-mirror/constants/wschat-mail-trash-mirror-job.constant';
import { WschatMailboxTrashScanService } from 'src/modules/messaging/wschat-mail-trash-mirror/services/wschat-mailbox-trash-scan.service';
import { destroyWschatMailTrashTwins } from 'src/modules/messaging/wschat-mail-trash-mirror/utils/destroy-wschat-mail-trash-twins.util';

// «Удалили в почте — ушло в «Корзину» CRM» for one IMAP mailbox after its sync (bridge README, "Mail").
// Never throws; the twin cleanup and the mailbox scan fail apart, one log line each
@Injectable()
export class WschatMailTrashMirrorService {
  private readonly logger = new Logger(WschatMailTrashMirrorService.name);

  constructor(
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    private readonly wschatMailboxTrashScanService: WschatMailboxTrashScanService,
    @InjectRepository(MessageChannelEntity)
    private readonly messageChannelRepository: Repository<MessageChannelEntity>,
    @InjectWorkspaceScopedRepository(MessageFolderEntity)
    private readonly messageFolderRepository: WorkspaceScopedRepository<MessageFolderEntity>,
  ) {}

  async mirror({
    workspaceId,
    messageChannelId,
  }: WschatMailTrashMirrorJobData): Promise<void> {
    const run = (step: string, work: () => Promise<void>) =>
      work().catch((error) =>
        this.logger.warn(
          `Workspace ${workspaceId}, message channel ${messageChannelId}: mailbox trash mirror, ${step} skipped (${formatMailFailureReason(error)})`,
        ),
      );

    await run('start', async () => {
      if (
        !(await isWschatMailTrashFieldsActive(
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
        messageChannel.connectedAccount.provider !==
          ConnectedAccountProvider.IMAP_SMTP_CALDAV
      ) {
        return;
      }

      await this.workspaceOrmManager.executeInWorkspaceContext(async () => {
        const repositories = {
          repository:
            this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
              'messageChannelMessageAssociation',
            ),
          // A bookkeeping write: no record events for it
          bookkeepingRepository:
            this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageChannelMessageAssociationWorkspaceEntity>(
              'messageChannelMessageAssociation',
              { shouldSkipEventEmission: true },
            ),
        };

        await run('CRM trash twins', () =>
          destroyWschatMailTrashTwins(
            repositories.repository,
            messageChannelId,
          ),
        );
        await run('mailbox trash', async () => {
          const importedFolderExternalIds = await findImportedFolderExternalIds(
            {
              workspaceId,
              imapChannelIds: [messageChannelId],
              messageChannelRepository: this.messageChannelRepository,
              messageFolderRepository: this.messageFolderRepository,
            },
          );

          await this.wschatMailboxTrashScanService.scan({
            workspaceId,
            messageChannelId,
            connectedAccountId: messageChannel.connectedAccountId,
            importedFolderExternalIds:
              importedFolderExternalIds.get(messageChannelId) ?? [],
            repositories,
          });
        });
      }, buildSystemAuthContext(workspaceId));
    });
  }
}
