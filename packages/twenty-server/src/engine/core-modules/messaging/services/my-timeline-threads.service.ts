import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { isNonEmptyString } from '@sniptt/guards';
import { MessageChannelType } from 'twenty-shared/types';
import { escapeForIlike, isDefined } from 'twenty-shared/utils';
import { In, type Repository } from 'typeorm';

import { MyTimelineThreadsBox } from 'src/engine/core-modules/messaging/dtos/my-timeline-threads-box.enum';
import { type MyTimelineThreadsWithTotalDTO } from 'src/engine/core-modules/messaging/dtos/my-timeline-thread.dto';
import { type TimelineThreadChannelDTO } from 'src/engine/core-modules/messaging/dtos/timeline-thread-channel.dto';
import {
  buildMyTimelineThreads,
  type MyMessageParticipantRow,
  type MyMessageRow,
} from 'src/engine/core-modules/messaging/utils/build-my-timeline-threads.util';
import { ConnectedAccountEntity } from 'src/engine/metadata-modules/connected-account/entities/connected-account.entity';
import { MessageChannelEntity } from 'src/engine/metadata-modules/message-channel/entities/message-channel.entity';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/query-builder/workspace-select-query-builder';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { getWorkspaceSchemaName } from 'src/engine/workspace-datasource/utils/get-workspace-schema-name.util';
import { type MessageParticipantWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-participant.workspace-entity';
import { type MessageThreadWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-thread.workspace-entity';
import { type MessageWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message.workspace-entity';

const MAIL_CHANNEL_TYPES = [
  MessageChannelType.EMAIL,
  MessageChannelType.EMAIL_GROUP,
];

const DIRECTION_BY_BOX: Record<
  MyTimelineThreadsBox,
  MyMessageRow['direction'] | null
> = {
  [MyTimelineThreadsBox.ALL]: null,
  [MyTimelineThreadsBox.INBOX]: 'INCOMING',
  [MyTimelineThreadsBox.SENT]: 'OUTGOING',
};

export type OwnMailChannels = {
  messageChannelIds: string[];
  ownHandles: Set<string>;
  channelByMessageChannelId: Map<string, TimelineThreadChannelDTO>;
};

// The «Почта» page (bridge README, "Mail"): threads of the caller's own mail channels only, whatever their
// visibility; colleagues' channels never enter a query, so no visibility setting can widen it
@Injectable()
export class MyTimelineThreadsService {
  constructor(
    private readonly workspaceOrmManager: WorkspaceOrmManager,
    @InjectRepository(MessageChannelEntity)
    private readonly messageChannelRepository: Repository<MessageChannelEntity>,
    @InjectRepository(ConnectedAccountEntity)
    private readonly connectedAccountRepository: Repository<ConnectedAccountEntity>,
  ) {}

  async getMyTimelineThreads({
    userWorkspaceId,
    workspaceId,
    page,
    pageSize,
    box,
    search,
  }: {
    userWorkspaceId: string;
    workspaceId: string;
    page: number;
    pageSize: number;
    box: MyTimelineThreadsBox;
    search?: string | null;
  }): Promise<MyTimelineThreadsWithTotalDTO> {
    const ownMailChannels = await this.findOwnMailChannels({
      userWorkspaceId,
      workspaceId,
    });

    if (ownMailChannels.messageChannelIds.length === 0) {
      return { totalNumberOfThreads: 0, timelineThreads: [] };
    }

    const searchWords = (search ?? '')
      .trim()
      .split(/\s+/)
      .filter(isNonEmptyString);

    return this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      const { totalNumberOfThreads, messageThreadIds } =
        await this.findThreadPage({
          workspaceId,
          messageChannelIds: ownMailChannels.messageChannelIds,
          direction: DIRECTION_BY_BOX[box],
          searchWords,
          offset: (page - 1) * pageSize,
          pageSize,
        });

      if (messageThreadIds.length === 0) {
        return { totalNumberOfThreads, timelineThreads: [] };
      }

      const messages = await this.findOwnMessages({
        messageThreadIds,
        messageChannelIds: ownMailChannels.messageChannelIds,
      });

      return {
        totalNumberOfThreads,
        timelineThreads: buildMyTimelineThreads({
          messageThreadIds,
          messages,
          participants: await this.findParticipants(
            this.lastMessageIdsByThread(messages),
          ),
          ownHandles: ownMailChannels.ownHandles,
          channelByMessageChannelId: ownMailChannels.channelByMessageChannelId,
        }),
      };
    }, buildSystemAuthContext(workspaceId));
  }

  async findOwnMailChannels({
    userWorkspaceId,
    workspaceId,
  }: {
    userWorkspaceId: string;
    workspaceId: string;
  }): Promise<OwnMailChannels> {
    const connectedAccounts = await this.connectedAccountRepository.find({
      where: { userWorkspaceId, workspaceId },
      select: {
        id: true,
        handle: true,
        handleAliases: true,
        provider: true,
        applicationId: true,
      },
    });

    if (connectedAccounts.length === 0) {
      return {
        messageChannelIds: [],
        ownHandles: new Set(),
        channelByMessageChannelId: new Map(),
      };
    }

    const messageChannels = await this.messageChannelRepository.find({
      where: {
        workspaceId,
        type: In(MAIL_CHANNEL_TYPES),
        connectedAccountId: In(connectedAccounts.map(({ id }) => id)),
      },
      select: { id: true, handle: true, type: true, connectedAccountId: true },
    });

    const connectedAccountById = new Map(
      connectedAccounts.map((account) => [account.id, account]),
    );
    const ownHandles = new Set(
      [
        ...connectedAccounts.flatMap((account) => [
          account.handle,
          ...(account.handleAliases ?? []),
        ]),
        ...messageChannels.map((channel) => channel.handle),
      ]
        .filter(isNonEmptyString)
        .map((handle) => handle.trim().toLowerCase()),
    );
    const channelByMessageChannelId = new Map<string, TimelineThreadChannelDTO>(
      messageChannels.flatMap((channel) => {
        const account = connectedAccountById.get(channel.connectedAccountId);

        return isDefined(account)
          ? [
              [
                channel.id,
                {
                  type: channel.type,
                  provider: account.provider,
                  applicationId: account.applicationId ?? null,
                  conversationStyle: null,
                },
              ],
            ]
          : [];
      }),
    );

    return {
      messageChannelIds: messageChannels.map(({ id }) => id),
      ownHandles,
      channelByMessageChannelId,
    };
  }

  private async findThreadPage({
    workspaceId,
    messageChannelIds,
    direction,
    searchWords,
    offset,
    pageSize,
  }: {
    workspaceId: string;
    messageChannelIds: string[];
    direction: MyMessageRow['direction'] | null;
    searchWords: string[];
    offset: number;
    pageSize: number;
  }): Promise<{ totalNumberOfThreads: number; messageThreadIds: string[] }> {
    const messageThreadRepository =
      this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageThreadWorkspaceEntity>(
        'messageThread',
      );
    const schemaName = getWorkspaceSchemaName(workspaceId);

    const totalQueryBuilder =
      messageThreadRepository.createQueryBuilder('messageThread');
    const threadIdsQueryBuilder = messageThreadRepository
      .createQueryBuilder('messageThread')
      .select('messageThread.id', 'id')
      .addSelect('MAX(ownMessages.receivedAt)', 'max_received_at')
      .innerJoin('messageThread.messages', 'ownMessages')
      .innerJoin(
        'ownMessages.messageChannelMessageAssociations',
        'ownAssociations',
      )
      .andWhere('ownAssociations.messageChannelId IN (:...ownChannelIds)', {
        ownChannelIds: messageChannelIds,
      });

    this.applyOwnMessageCondition(totalQueryBuilder, {
      schemaName,
      messageChannelIds,
      direction,
    });

    // The ordering join already keeps own messages; the box still needs one own message of its direction
    if (isDefined(direction)) {
      this.applyOwnMessageCondition(threadIdsQueryBuilder, {
        schemaName,
        messageChannelIds,
        direction,
      });
    }

    for (const queryBuilder of [totalQueryBuilder, threadIdsQueryBuilder]) {
      this.applySearch(queryBuilder, {
        schemaName,
        messageChannelIds,
        searchWords,
      });
    }

    const totalNumberOfThreads = await totalQueryBuilder.getCount();
    const rows = await threadIdsQueryBuilder
      .groupBy('messageThread.id')
      .orderBy('max_received_at', 'DESC')
      .offset(offset)
      .limit(pageSize)
      .getRawMany<{ id: string }>();

    return { totalNumberOfThreads, messageThreadIds: rows.map(({ id }) => id) };
  }

  private applyOwnMessageCondition(
    queryBuilder: WorkspaceSelectQueryBuilder,
    {
      schemaName,
      messageChannelIds,
      direction,
    }: {
      schemaName: string;
      messageChannelIds: string[];
      direction: MyMessageRow['direction'] | null;
    },
  ): void {
    queryBuilder.andWhere(
      `EXISTS (
        SELECT 1
        FROM "${schemaName}"."message" "boxMessage"
        INNER JOIN "${schemaName}"."messageChannelMessageAssociation" "boxAssociation"
          ON "boxAssociation"."messageId" = "boxMessage"."id"
          AND "boxAssociation"."deletedAt" IS NULL
        WHERE "boxMessage"."messageThreadId" = "messageThread"."id"
          AND "boxMessage"."deletedAt" IS NULL
          AND "boxAssociation"."messageChannelId" IN (:...boxChannelIds)
          ${isDefined(direction) ? 'AND "boxAssociation"."direction" = :boxDirection' : ''}
      )`,
      {
        boxChannelIds: messageChannelIds,
        ...(isDefined(direction) ? { boxDirection: direction } : {}),
      },
    );
  }

  // Every word must match the subject or a participant of one of the caller's own messages of the thread
  private applySearch(
    queryBuilder: WorkspaceSelectQueryBuilder,
    {
      schemaName,
      messageChannelIds,
      searchWords,
    }: {
      schemaName: string;
      messageChannelIds: string[];
      searchWords: string[];
    },
  ): void {
    searchWords.forEach((searchWord, index) => {
      const parameterName = `searchWord${index}`;

      queryBuilder.andWhere(
        `EXISTS (
          SELECT 1
          FROM "${schemaName}"."message" "searchMessage"
          INNER JOIN "${schemaName}"."messageChannelMessageAssociation" "searchAssociation"
            ON "searchAssociation"."messageId" = "searchMessage"."id"
            AND "searchAssociation"."deletedAt" IS NULL
          WHERE "searchMessage"."messageThreadId" = "messageThread"."id"
            AND "searchMessage"."deletedAt" IS NULL
            AND "searchAssociation"."messageChannelId" IN (:...searchChannelIds)
            AND (
              "searchMessage"."subject" ILIKE :${parameterName}
              OR EXISTS (
                SELECT 1
                FROM "${schemaName}"."messageParticipant" "searchParticipant"
                WHERE "searchParticipant"."messageId" = "searchMessage"."id"
                  AND "searchParticipant"."deletedAt" IS NULL
                  AND (
                    "searchParticipant"."handle" ILIKE :${parameterName}
                    OR "searchParticipant"."displayName" ILIKE :${parameterName}
                  )
              )
            )
        )`,
        {
          searchChannelIds: messageChannelIds,
          [parameterName]: `%${escapeForIlike(searchWord)}%`,
        },
      );
    });
  }

  private async findOwnMessages({
    messageThreadIds,
    messageChannelIds,
  }: {
    messageThreadIds: string[];
    messageChannelIds: string[];
  }): Promise<MyMessageRow[]> {
    const messageRepository =
      this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageWorkspaceEntity>(
        'message',
      );

    return messageRepository
      .createQueryBuilder('message')
      .select('message.id', 'id')
      .addSelect('message.messageThreadId', 'messageThreadId')
      .addSelect('message.subject', 'subject')
      .addSelect('message.text', 'text')
      .addSelect('message.receivedAt', 'receivedAt')
      .addSelect('message.isDraft', 'isDraft')
      .addSelect('association.direction', 'direction')
      .addSelect('association.messageChannelId', 'messageChannelId')
      .innerJoin('message.messageChannelMessageAssociations', 'association')
      .andWhere('message.messageThreadId IN (:...messageThreadIds)', {
        messageThreadIds,
      })
      .andWhere('association.messageChannelId IN (:...ownChannelIds)', {
        ownChannelIds: messageChannelIds,
      })
      .orderBy('message.receivedAt', 'DESC')
      .getRawMany<MyMessageRow>();
  }

  private lastMessageIdsByThread(messages: MyMessageRow[]): string[] {
    const lastMessageIdByThreadId = new Map<string, MyMessageRow>();

    for (const message of messages) {
      const current = lastMessageIdByThreadId.get(message.messageThreadId);

      if (
        !isDefined(current) ||
        new Date(message.receivedAt ?? 0).getTime() >
          new Date(current.receivedAt ?? 0).getTime()
      ) {
        lastMessageIdByThreadId.set(message.messageThreadId, message);
      }
    }

    return [...lastMessageIdByThreadId.values()].map(({ id }) => id);
  }

  private async findParticipants(
    messageIds: string[],
  ): Promise<MyMessageParticipantRow[]> {
    if (messageIds.length === 0) {
      return [];
    }

    const messageParticipantRepository =
      this.workspaceOrmManager.getRepositoryWithoutPermissionChecks<MessageParticipantWorkspaceEntity>(
        'messageParticipant',
      );

    return messageParticipantRepository
      .createQueryBuilder('messageParticipant')
      .select('messageParticipant.messageId', 'messageId')
      .addSelect('messageParticipant.role', 'role')
      .addSelect('messageParticipant.handle', 'handle')
      .addSelect('messageParticipant.displayName', 'displayName')
      .addSelect('messageParticipant.personId', 'personId')
      .addSelect('messageParticipant.workspaceMemberId', 'workspaceMemberId')
      .addSelect('"person"."nameFirstName"', 'personFirstName')
      .addSelect('"person"."nameLastName"', 'personLastName')
      .addSelect('"workspaceMember"."nameFirstName"', 'memberFirstName')
      .addSelect('"workspaceMember"."nameLastName"', 'memberLastName')
      .leftJoin('messageParticipant.person', 'person')
      .leftJoin('messageParticipant.workspaceMember', 'workspaceMember')
      .andWhere('messageParticipant.messageId IN (:...messageIds)', {
        messageIds,
      })
      .getRawMany<MyMessageParticipantRow>();
  }
}
