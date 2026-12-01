import { Injectable, Logger } from '@nestjs/common';

import { isDefined } from 'twenty-shared/utils';

import {
  type MyMailThreadChangeDTO,
  MyMailThreadChangeOutcome,
  MyMailThreadChangeReason,
} from 'src/engine/core-modules/messaging/dtos/my-mail-thread-change.dto';
import {
  type MailboxSessions,
  MyMailboxTrashService,
} from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import {
  MyTimelineThreadsService,
  type OwnMailChannels,
} from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import {
  findOwnThreadAssociations,
  groupByThread,
  type OwnThreadAssociation,
} from 'src/engine/core-modules/messaging/utils/find-own-thread-associations.util';
import { isWschatMailTrashFieldsActive } from 'src/engine/core-modules/messaging/utils/is-wschat-mail-categories-field-active.util';
import { writeOwnAssociations } from 'src/engine/core-modules/messaging/utils/write-own-associations.util';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';
import { parseMessageId } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/parse-message-id.util';

type AssociationRepository =
  WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>;

type Repositories = {
  repository: AssociationRepository;
  bookkeepingRepository: AssociationRepository;
};

type ReturnedAssociation =
  | { kind: 'restore'; values: Record<string, unknown> | null }
  // Restored in the CRM as it is; the reason says why the mailbox was not changed
  | { kind: 'restore-gone'; reason: MyMailThreadChangeReason }
  | { kind: 'failed'; reason: MyMailThreadChangeReason };

const CLEARED_TRASH_FIELDS = {
  wschatMailTrashLabels: null,
  wschatMailTrashExternalId: null,
};

const linkKey = ({ messageChannelId, messageId }: OwnThreadAssociation) =>
  `${messageChannelId}:${messageId}`;

const deletedAtTime = ({ deletedAt }: OwnThreadAssociation) =>
  isDefined(deletedAt) ? new Date(deletedAt).getTime() : 0;

// «Восстановить» in «Корзина» (bridge README, "Mail"): the caller's own deleted links come back, and a
// message moved to the mailbox trash goes back to its folder first
@Injectable()
export class MyMailThreadsRestoreService {
  private readonly logger = new Logger(MyMailThreadsRestoreService.name);

  constructor(
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly myTimelineThreadsService: MyTimelineThreadsService,
    private readonly myMailboxTrashService: MyMailboxTrashService,
  ) {}

  async restoreThreads({
    userWorkspaceId,
    workspaceId,
    messageThreadIds,
  }: {
    userWorkspaceId: string;
    workspaceId: string;
    messageThreadIds: string[];
  }): Promise<MyMailThreadChangeDTO[]> {
    const ownMailChannels =
      await this.myTimelineThreadsService.findOwnMailChannels({
        userWorkspaceId,
        workspaceId,
      });

    if (ownMailChannels.messageChannelIds.length === 0) {
      return [];
    }

    const isTrashLabelsFieldActive = await isWschatMailTrashFieldsActive(
      this.workspaceCacheService,
      workspaceId,
    );

    return this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      const repositories: Repositories = {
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
      const query = {
        messageThreadIds,
        messageChannelIds: ownMailChannels.messageChannelIds,
      };
      const deletedByThread = groupByThread(
        await findOwnThreadAssociations(repositories.repository, {
          ...query,
          associationState: 'trashed',
          withTrashFields: isTrashLabelsFieldActive,
        }),
      );
      const liveLinkKeys = new Set(
        (
          await findOwnThreadAssociations(repositories.repository, {
            ...query,
            associationState: 'live',
            withTrashFields: false,
          })
        ).map(linkKey),
      );
      const sessions = this.myMailboxTrashService.createSessions();
      const changes: MyMailThreadChangeDTO[] = [];

      try {
        for (const messageThreadId of new Set(messageThreadIds)) {
          const deleted = deletedByThread.get(messageThreadId);

          if (!isDefined(deleted)) {
            continue;
          }

          // One thread that breaks (a write included) must not take the others' answers with it
          changes.push(
            await this.restoreThread({
              messageThreadId,
              deleted,
              liveLinkKeys,
              ownMailChannels,
              sessions,
              repositories,
            }).catch((error) => {
              this.logger.warn(
                `«Почта» restore of thread ${messageThreadId} failed: ${error?.name ?? 'Error'}`,
              );

              return {
                messageThreadId,
                outcome: MyMailThreadChangeOutcome.FAILED,
                reason: null,
              };
            }),
          );
        }
      } finally {
        await sessions.closeAll();
      }

      return changes;
    }, buildSystemAuthContext(workspaceId));
  }

  private async restoreThread({
    messageThreadId,
    deleted,
    liveLinkKeys,
    ownMailChannels,
    sessions,
    repositories,
  }: {
    messageThreadId: string;
    deleted: OwnThreadAssociation[];
    liveLinkKeys: Set<string>;
    ownMailChannels: OwnMailChannels;
    sessions: MailboxSessions;
    repositories: Repositories;
  }): Promise<MyMailThreadChangeDTO> {
    const { candidates, twinIds } = this.splitTwins(deleted, liveLinkKeys);
    const { messageChannelIds } = ownMailChannels;

    // The import brought the message back on its own, or it was deleted twice: one link may live
    await writeOwnAssociations(repositories.repository, {
      associationIds: twinIds,
      messageChannelIds,
      write: { kind: 'destroy' },
    });

    const restoredIds: string[] = [];
    let crmOnlyReason: MyMailThreadChangeReason | null = null;
    let failure: MyMailThreadChangeReason | null = null;

    for (const association of candidates) {
      const returned = await this.returnToMailbox(
        association,
        ownMailChannels,
        sessions,
      );

      if (returned.kind === 'failed') {
        failure ??= returned.reason;
        continue;
      }

      if (returned.kind === 'restore-gone') {
        crmOnlyReason ??= returned.reason;
      }

      const values =
        returned.kind === 'restore' ? returned.values : CLEARED_TRASH_FIELDS;

      if (isDefined(values)) {
        await writeOwnAssociations(repositories.bookkeepingRepository, {
          associationIds: [association.id],
          messageChannelIds,
          write: { kind: 'update', values },
        });
      }

      restoredIds.push(association.id);
    }

    await writeOwnAssociations(repositories.repository, {
      associationIds: restoredIds,
      messageChannelIds,
      write: { kind: 'restore' },
    });

    if (isDefined(failure)) {
      return {
        messageThreadId,
        outcome: MyMailThreadChangeOutcome.FAILED,
        reason: failure,
      };
    }

    return isDefined(crmOnlyReason)
      ? {
          messageThreadId,
          outcome: MyMailThreadChangeOutcome.CRM_ONLY,
          reason: crmOnlyReason,
        }
      : {
          messageThreadId,
          outcome: MyMailThreadChangeOutcome.DONE,
          reason: null,
        };
  }

  // The unique link (mailbox, message) admits one living row: the latest deletion is the one to bring back
  private splitTwins(
    deleted: OwnThreadAssociation[],
    liveLinkKeys: Set<string>,
  ): { candidates: OwnThreadAssociation[]; twinIds: string[] } {
    const candidates: OwnThreadAssociation[] = [];
    const twinIds: string[] = [];
    const latestFirst = [...deleted].sort(
      (first, second) => deletedAtTime(second) - deletedAtTime(first),
    );
    const takenKeys = new Set(liveLinkKeys);

    for (const association of latestFirst) {
      if (takenKeys.has(linkKey(association))) {
        twinIds.push(association.id);
        continue;
      }

      takenKeys.add(linkKey(association));
      candidates.push(association);
    }

    return { candidates, twinIds };
  }

  private async returnToMailbox(
    association: OwnThreadAssociation,
    ownMailChannels: OwnMailChannels,
    sessions: MailboxSessions,
  ): Promise<ReturnedAssociation> {
    if (!isDefined(association.trashLabels)) {
      return { kind: 'restore', values: null };
    }

    const parsed = isDefined(association.messageExternalId)
      ? parseMessageId(association.messageExternalId)
      : null;
    const connectedAccountId =
      ownMailChannels.connectedAccountIdByMessageChannelId.get(
        association.messageChannelId,
      );

    if (!isDefined(parsed) || !isDefined(connectedAccountId)) {
      return {
        kind: 'restore-gone',
        reason: MyMailThreadChangeReason.MESSAGE_GONE_FROM_MAILBOX,
      };
    }

    const session = await sessions.get(connectedAccountId);

    if (!isDefined(session)) {
      return {
        kind: 'failed',
        reason: MyMailThreadChangeReason.MAILBOX_UNREACHABLE,
      };
    }

    const outcome = await this.myMailboxTrashService.returnFromTrash(session, {
      folder: parsed.folder,
      headerMessageId: association.headerMessageId,
      trashExternalId: association.trashExternalId,
      labels: association.trashLabels,
    });

    if (outcome.kind === 'failed') {
      return outcome;
    }

    if (outcome.kind === 'gone') {
      return { kind: 'restore-gone', reason: outcome.reason };
    }

    return {
      kind: 'restore',
      values: {
        ...CLEARED_TRASH_FIELDS,
        ...(isDefined(outcome.uid)
          ? { messageExternalId: `${parsed.folder}:${outcome.uid}` }
          : {}),
      },
    };
  }
}
