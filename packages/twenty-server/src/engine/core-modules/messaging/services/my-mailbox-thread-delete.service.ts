import { Injectable } from '@nestjs/common';

import { isString } from '@sniptt/guards';
import { ConnectedAccountProvider } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import {
  type MyMailThreadChangeDTO,
  MyMailThreadChangeOutcome,
  MyMailThreadChangeReason,
} from 'src/engine/core-modules/messaging/dtos/my-mail-thread-change.dto';
import {
  type MailboxSession,
  type MailboxSessions,
  MyMailboxTrashService,
} from 'src/engine/core-modules/messaging/services/my-mailbox-trash.service';
import { type OwnMailChannels } from 'src/engine/core-modules/messaging/services/my-timeline-threads.service';
import { type OwnThreadAssociation } from 'src/engine/core-modules/messaging/utils/find-own-thread-associations.util';
import { isRealMessageId } from 'src/engine/core-modules/messaging/utils/match-mailbox-message-id.util';
import { writeOwnAssociations } from 'src/engine/core-modules/messaging/utils/write-own-associations.util';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { type MessageChannelMessageAssociationWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-channel-message-association.workspace-entity';
import { getImapFolderPath } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/get-imap-folder-path.util';
import { normalizeImapUnicode } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/normalize-imap-unicode.util';
import { parseMessageId } from 'src/modules/messaging/message-import-manager/drivers/imap/utils/parse-message-id.util';

type AssociationRepository =
  WorkspaceRepository<MessageChannelMessageAssociationWorkspaceEntity>;

export type MailboxDeleteContext = {
  ownMailChannels: OwnMailChannels;
  importedFolderExternalIds: Map<string, string[]>;
  sessions: MailboxSessions;
  repository: AssociationRepository;
  bookkeepingRepository: AssociationRepository;
};

type UidAssociation = { uid: number; association: OwnThreadAssociation };

type FolderGroup = {
  messageChannelId: string;
  connectedAccountId: string;
  folder: string;
  messages: UidAssociation[];
};

type ReadyGroup = FolderGroup & { session: MailboxSession; trashPath: string };

// Where each moved link's message now is in the mailbox trash, null when the trash could not say
type TrashPlaceById = Map<string, string | null>;

const failed = (
  messageThreadId: string,
  reason: MyMailThreadChangeReason,
): MyMailThreadChangeDTO => ({
  messageThreadId,
  outcome: MyMailThreadChangeOutcome.FAILED,
  reason,
});

// «И в почтовом ящике» for one thread (bridge README, "Mail"): every message is checked in place before
// the first move; labels are written while the link lives, so a lost answer can be finished later
@Injectable()
export class MyMailboxThreadDeleteService {
  constructor(private readonly myMailboxTrashService: MyMailboxTrashService) {}

  async deleteThread({
    messageThreadId,
    associations,
    context,
  }: {
    messageThreadId: string;
    associations: OwnThreadAssociation[];
    context: MailboxDeleteContext;
  }): Promise<MyMailThreadChangeDTO> {
    const { folderGroups, crmOnlyIds } = this.groupByMailboxFolder(
      associations,
      context.ownMailChannels,
    );
    // Such a message cannot be recognised on the server, so it is never moved there
    const hasMessageWithoutRealId = folderGroups.some(({ messages }) =>
      messages.some(
        ({ association }) => !isRealMessageId(association.headerMessageId),
      ),
    );

    if (hasMessageWithoutRealId) {
      return failed(
        messageThreadId,
        MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
      );
    }

    const ready: ReadyGroup[] = [];

    for (const group of folderGroups) {
      const readyOrReason = await this.prepare(group, context);

      if (isString(readyOrReason)) {
        return failed(messageThreadId, readyOrReason);
      }
      ready.push(readyOrReason);
    }

    const alreadyInTrashIds: string[] = [];
    const toMove: { group: ReadyGroup; messages: UidAssociation[] }[] = [];
    const trashPlaceById: TrashPlaceById = new Map();

    for (const group of ready) {
      if (
        normalizeImapUnicode(group.folder, group.session.client) ===
        group.trashPath
      ) {
        alreadyInTrashIds.push(
          ...group.messages.map(({ association }) => association.id),
        );
        continue;
      }

      const checked = await this.checkInPlace(group, trashPlaceById);

      if (!isDefined(checked)) {
        return failed(
          messageThreadId,
          MyMailThreadChangeReason.MESSAGE_MOVED_IN_MAILBOX,
        );
      }
      if (checked.messages.length > 0) {
        toMove.push(checked);
      }
    }

    let failure: MyMailThreadChangeReason | null = null;

    for (const { group, messages } of toMove) {
      const reason = await this.move(group, messages, trashPlaceById, context);

      failure ??= reason;
    }

    await this.writeMovedToTrash(trashPlaceById, context);

    if (isDefined(failure)) {
      return failed(messageThreadId, failure);
    }

    await writeOwnAssociations(context.repository, {
      associationIds: [...alreadyInTrashIds, ...crmOnlyIds],
      messageChannelIds: context.ownMailChannels.messageChannelIds,
      write: { kind: 'soft-delete' },
    });

    return crmOnlyIds.length > 0
      ? {
          messageThreadId,
          outcome: MyMailThreadChangeOutcome.CRM_ONLY,
          reason: MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED,
        }
      : {
          messageThreadId,
          outcome: MyMailThreadChangeOutcome.DONE,
          reason: null,
        };
  }

  // The mailbox must connect, MOVE with UIDPLUS, have a trash, and that trash must not be a folder the import reads
  private async prepare(
    group: FolderGroup,
    context: MailboxDeleteContext,
  ): Promise<ReadyGroup | MyMailThreadChangeReason> {
    const session = await context.sessions.get(group.connectedAccountId);

    if (!isDefined(session)) {
      return MyMailThreadChangeReason.MAILBOX_UNREACHABLE;
    }

    if (!session.canMove) {
      return MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED;
    }

    const trashPath = await this.myMailboxTrashService.getTrashPath(session);

    if (!isDefined(trashPath)) {
      return MyMailThreadChangeReason.MAILBOX_TRASH_NOT_FOUND;
    }

    const isTrashImported = (
      context.importedFolderExternalIds.get(group.messageChannelId) ?? []
    ).some(
      (externalId) =>
        getImapFolderPath(externalId, session.client) === trashPath,
    );

    return isTrashImported
      ? MyMailThreadChangeReason.MAILBOX_NOT_SUPPORTED
      : { ...group, session, trashPath };
  }

  // null: a message is not where the CRM has it (and not a leftover of an interrupted move found in the trash)
  private async checkInPlace(
    group: ReadyGroup,
    trashPlaceById: TrashPlaceById,
  ): Promise<{ group: ReadyGroup; messages: UidAssociation[] } | null> {
    const { labelsByConfirmedUid } =
      await this.myMailboxTrashService.inspectFolder(group.session, {
        folder: group.folder,
        messages: group.messages.map(({ uid, association }) => ({
          uid,
          headerMessageId: association.headerMessageId,
        })),
      });
    const messages: UidAssociation[] = [];

    for (const message of group.messages) {
      const labels = labelsByConfirmedUid.get(message.uid);

      if (isDefined(labels)) {
        messages.push(message);
        message.association.trashLabels = labels;
        continue;
      }

      const trashUid = isDefined(message.association.trashLabels)
        ? await this.myMailboxTrashService.findInTrash(
            group.session,
            message.association.headerMessageId,
          )
        : null;

      if (!isDefined(trashUid)) {
        return null;
      }

      trashPlaceById.set(
        message.association.id,
        `${group.trashPath}:${trashUid}`,
      );
    }

    return { group, messages };
  }

  // Returns the failure of this folder, if any; what moved is recorded in trashPlaceById
  private async move(
    group: ReadyGroup,
    messages: UidAssociation[],
    trashPlaceById: TrashPlaceById,
    context: MailboxDeleteContext,
  ): Promise<MyMailThreadChangeReason | null> {
    await this.writeLabels(messages, context);

    const outcome = await this.myMailboxTrashService.moveToTrash(
      group.session,
      {
        folder: group.folder,
        messages: messages.map(({ uid, association }) => ({
          uid,
          headerMessageId: association.headerMessageId,
        })),
      },
    );

    // Labels stay: the next attempt finds the message in the trash and finishes
    if (outcome.kind === 'unknown') {
      return outcome.reason;
    }

    const stayed = messages.filter(({ uid }) =>
      outcome.stayedUids.includes(uid),
    );

    await writeOwnAssociations(context.bookkeepingRepository, {
      associationIds: stayed.map(({ association }) => association.id),
      messageChannelIds: context.ownMailChannels.messageChannelIds,
      write: { kind: 'update', values: { wschatMailTrashLabels: null } },
    });

    for (const { uid, association } of messages) {
      if (outcome.trashUidByUid.has(uid)) {
        const trashUid = outcome.trashUidByUid.get(uid);

        trashPlaceById.set(
          association.id,
          isDefined(trashUid) ? `${group.trashPath}:${trashUid}` : null,
        );
      }
    }

    return stayed.length > 0
      ? MyMailThreadChangeReason.MAILBOX_MOVE_FAILED
      : null;
  }

  private async writeLabels(
    messages: UidAssociation[],
    context: MailboxDeleteContext,
  ): Promise<void> {
    const idsByLabels = new Map<string, string[]>();

    for (const { association } of messages) {
      const key = JSON.stringify(association.trashLabels ?? []);

      idsByLabels.set(key, [...(idsByLabels.get(key) ?? []), association.id]);
    }

    for (const [key, associationIds] of idsByLabels) {
      await writeOwnAssociations(context.bookkeepingRepository, {
        associationIds,
        messageChannelIds: context.ownMailChannels.messageChannelIds,
        write: {
          kind: 'update',
          values: { wschatMailTrashLabels: JSON.parse(key) as string[] },
        },
      });
    }
  }

  private async writeMovedToTrash(
    trashPlaceById: TrashPlaceById,
    context: MailboxDeleteContext,
  ): Promise<void> {
    const { messageChannelIds } = context.ownMailChannels;

    for (const [associationId, trashPlace] of trashPlaceById) {
      await writeOwnAssociations(context.bookkeepingRepository, {
        associationIds: [associationId],
        messageChannelIds,
        write: {
          kind: 'update',
          values: { wschatMailTrashExternalId: trashPlace },
        },
      });
    }

    await writeOwnAssociations(context.repository, {
      associationIds: [...trashPlaceById.keys()],
      messageChannelIds,
      write: { kind: 'soft-delete' },
    });
  }

  private groupByMailboxFolder(
    associations: OwnThreadAssociation[],
    ownMailChannels: OwnMailChannels,
  ): { folderGroups: FolderGroup[]; crmOnlyIds: string[] } {
    const folderGroups = new Map<string, FolderGroup>();
    const crmOnlyIds: string[] = [];

    for (const association of associations) {
      const { messageChannelId } = association;
      const connectedAccountId =
        ownMailChannels.connectedAccountIdByMessageChannelId.get(
          messageChannelId,
        );
      const isImap =
        ownMailChannels.channelByMessageChannelId.get(messageChannelId)
          ?.provider === ConnectedAccountProvider.IMAP_SMTP_CALDAV;
      const parsed =
        isImap && isDefined(association.messageExternalId)
          ? parseMessageId(association.messageExternalId)
          : null;

      if (!isDefined(connectedAccountId) || !isDefined(parsed)) {
        crmOnlyIds.push(association.id);
        continue;
      }

      const key = JSON.stringify([messageChannelId, parsed.folder]);
      const group = folderGroups.get(key) ?? {
        messageChannelId,
        connectedAccountId,
        folder: parsed.folder,
        messages: [],
      };

      group.messages.push({ uid: parsed.uid, association });
      folderGroups.set(key, group);
    }

    return { folderGroups: [...folderGroups.values()], crmOnlyIds };
  }
}
