import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { isNonEmptyString } from '@sniptt/guards';
import { MessageChannelType } from 'twenty-shared/types';
import { escapeForIlike, isDefined } from 'twenty-shared/utils';
import { In, type Repository } from 'typeorm';

import { type MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';
import { MyTimelineThreadsBox } from 'src/engine/core-modules/messaging/dtos/my-timeline-threads-box.enum';
import { type MyTimelineThreadsWithTotalDTO } from 'src/engine/core-modules/messaging/dtos/my-timeline-thread.dto';
import { type TimelineThreadChannelDTO } from 'src/engine/core-modules/messaging/dtos/timeline-thread-channel.dto';
import { MyTimelineThreadsLabelService } from 'src/engine/core-modules/messaging/services/my-timeline-threads-label.service';
import {
  applyMyTimelineThreadsLabelCondition,
  type MyTimelineThreadsLabelFilter,
} from 'src/engine/core-modules/messaging/utils/apply-my-timeline-threads-label-condition.util';
import {
  buildMyTimelineThreads,
  MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH,
  type MyMessageParticipantRow,
  type MyMessageRow,
  type MyThreadStatsRow,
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

export const MY_TIMELINE_THREADS_SEARCH_MAX_WORDS = 5;

// Enough for the preview even after leading whitespace and quoted headers collapse
const MY_TIMELINE_THREAD_TEXT_READ_LENGTH =
  MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH * 4;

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
    private readonly myTimelineThreadsLabelService: MyTimelineThreadsLabelService,
  ) {}

  async getMyTimelineThreads({
    userWorkspaceId,
    workspaceId,
    page,
    pageSize,
    box,
    search,
    category,
    folderName,
  }: {
    userWorkspaceId: string;
    workspaceId: string;
    page: number;
    pageSize: number;
    box: MyTimelineThreadsBox;
    search?: string | null;
    category?: MyMailCategory | null;
    folderName?: string | null;
  }): Promise<MyTimelineThreadsWithTotalDTO> {
    const ownMailChannels = await this.findOwnMailChannels({
      userWorkspaceId,
      workspaceId,
    });

    if (ownMailChannels.messageChannelIds.length === 0) {
      return { totalNumberOfThreads: 0, timelineThreads: [] };
    }

    const labelFilter = await this.myTimelineThreadsLabelService.resolveFilter({
      workspaceId,
      messageChannelIds: ownMailChannels.messageChannelIds,
      category,
      folderName,
    });

    if (labelFilter?.kind === 'nothing') {
      return { totalNumberOfThreads: 0, timelineThreads: [] };
    }

    // Each word is one correlated EXISTS scan, so the rest of a long input is ignored
    const searchWords = (search ?? '')
      .trim()
      .split(/\s+/)
      .filter(isNonEmptyString)
      .slice(0, MY_TIMELINE_THREADS_SEARCH_MAX_WORDS);

    return this.workspaceOrmManager.executeInWorkspaceContext(async () => {
      const { totalNumberOfThreads, messageThreadIds } =
        await this.findThreadPage({
          workspaceId,
          messageChannelIds: ownMailChannels.messageChannelIds,
          direction: DIRECTION_BY_BOX[box],
          searchWords,
          labelFilter,
          offset: (page - 1) * pageSize,
          pageSize,
        });

      if (messageThreadIds.length === 0) {
        return { totalNumberOfThreads, timelineThreads: [] };
      }

      const ownMessagesOfPage = {
        messageThreadIds,
        messageChannelIds: ownMailChannels.messageChannelIds,
      };
      const [stats, lastMessages] = await Promise.all([
        this.findOwnThreadStats(ownMessagesOfPage),
        this.findOwnLastMessages(ownMessagesOfPage),
      ]);

      return {
        totalNumberOfThreads,
        timelineThreads: buildMyTimelineThreads({
          messageThreadIds,
          stats,
          lastMessages,
          participants: await this.findParticipants(
            lastMessages.map(({ id }) => id),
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
    labelFilter,
    offset,
    pageSize,
  }: {
    workspaceId: string;
    messageChannelIds: string[];
    direction: MyMessageRow['direction'] | null;
    searchWords: string[];
    labelFilter: Exclude<
      MyTimelineThreadsLabelFilter,
      { kind: 'nothing' }
    > | null;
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

      if (isDefined(labelFilter)) {
        applyMyTimelineThreadsLabelCondition(queryBuilder, {
          schemaName,
          messageChannelIds,
          direction,
          labelFilter,
        });
      }
    }

    const totalNumberOfThreads = await totalQueryBuilder.getCount();
    const rows = await threadIdsQueryBuilder
      .groupBy('messageThread.id')
      .orderBy('max_received_at', 'DESC', 'NULLS LAST')
      .addOrderBy('messageThread.id', 'ASC')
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

  private async findOwnThreadStats({
    messageThreadIds,
    messageChannelIds,
  }: {
    messageThreadIds: string[];
    messageChannelIds: string[];
  }): Promise<MyThreadStatsRow[]> {
    return (
      this.workspaceOrmManager
        .getRepositoryWithoutPermissionChecks<MessageWorkspaceEntity>('message')
        .createQueryBuilder('message')
        .select('message.messageThreadId', 'messageThreadId')
        // A message in two own mailboxes counts once
        .addSelect('COUNT(DISTINCT message.id)', 'messageCount')
        .addSelect(
          '(ARRAY_AGG(message.subject ORDER BY message.receivedAt ASC NULLS LAST, message.id ASC))[1]',
          'firstSubject',
        )
        .innerJoin('message.messageChannelMessageAssociations', 'association')
        .andWhere('message.messageThreadId IN (:...messageThreadIds)', {
          messageThreadIds,
        })
        .andWhere('association.messageChannelId IN (:...ownChannelIds)', {
          ownChannelIds: messageChannelIds,
        })
        .groupBy('message.messageThreadId')
        .getRawMany<MyThreadStatsRow>()
    );
  }

  // The newest own message of each thread, the only one whose text is read (and only its start)
  private async findOwnLastMessages({
    messageThreadIds,
    messageChannelIds,
  }: {
    messageThreadIds: string[];
    messageChannelIds: string[];
  }): Promise<MyMessageRow[]> {
    return this.workspaceOrmManager
      .getRepositoryWithoutPermissionChecks<MessageWorkspaceEntity>('message')
      .createQueryBuilder('message')
      .select('message.id', 'id')
      .addSelect('message.messageThreadId', 'messageThreadId')
      .addSelect('message.subject', 'subject')
      .addSelect(
        `LEFT(message.text, ${MY_TIMELINE_THREAD_TEXT_READ_LENGTH})`,
        'text',
      )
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
      .distinctOn(['message.messageThreadId'])
      .orderBy('message.messageThreadId', 'ASC')
      .addOrderBy('message.receivedAt', 'DESC', 'NULLS LAST')
      .addOrderBy('message.id', 'DESC')
      .getRawMany<MyMessageRow>();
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
