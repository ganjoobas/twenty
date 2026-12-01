import { Injectable } from '@nestjs/common';

import {
  applyOwnMessageCondition,
  applySearchCondition,
} from 'src/engine/core-modules/messaging/utils/apply-my-timeline-threads-message-conditions.util';
import {
  MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH,
  type MyMessageRow,
  type MyThreadStatsRow,
} from 'src/engine/core-modules/messaging/utils/build-my-timeline-threads.util';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/query-builder/workspace-select-query-builder';
import { WorkspaceOrmManager } from 'src/engine/twenty-orm/workspace-orm.manager';
import { getWorkspaceSchemaName } from 'src/engine/workspace-datasource/utils/get-workspace-schema-name.util';
import { type MessageThreadWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message-thread.workspace-entity';
import { type MessageWorkspaceEntity } from 'src/modules/messaging/common/standard-objects/message.workspace-entity';

const TRASH_TEXT_READ_LENGTH = MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH * 4;

// «Корзина» (bridge README, "Mail"): the same page as the other boxes, built from the caller's own
// soft-deleted links of living messages. withDeleted() lifts the ORM's deletedAt filter from every
// alias, so each alias gets its own condition back by hand
@Injectable()
export class MyTimelineThreadsTrashService {
  constructor(private readonly workspaceOrmManager: WorkspaceOrmManager) {}

  async findThreadPage({
    workspaceId,
    messageChannelIds,
    searchWords,
    offset,
    pageSize,
  }: {
    workspaceId: string;
    messageChannelIds: string[];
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

    applyOwnMessageCondition(totalQueryBuilder, {
      schemaName,
      messageChannelIds,
      direction: null,
      associationState: 'trashed',
    });

    const threadIdsQueryBuilder = messageThreadRepository
      .createQueryBuilder('messageThread')
      .withDeleted()
      .select('messageThread.id', 'id')
      .addSelect('MAX(ownMessages.receivedAt)', 'max_received_at')
      .innerJoin('messageThread.messages', 'ownMessages')
      .innerJoin(
        'ownMessages.messageChannelMessageAssociations',
        'ownAssociations',
      )
      .andWhere('messageThread.deletedAt IS NULL')
      .andWhere('ownMessages.deletedAt IS NULL')
      .andWhere('ownAssociations.deletedAt IS NOT NULL')
      .andWhere('ownAssociations.messageChannelId IN (:...ownChannelIds)', {
        ownChannelIds: messageChannelIds,
      });

    for (const queryBuilder of [totalQueryBuilder, threadIdsQueryBuilder]) {
      applySearchCondition(queryBuilder, {
        schemaName,
        messageChannelIds,
        searchWords,
        associationState: 'trashed',
      });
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

  async findOwnThreadStats(ownMessagesOfPage: {
    messageThreadIds: string[];
    messageChannelIds: string[];
  }): Promise<MyThreadStatsRow[]> {
    return this.trashedMessagesOfPage(ownMessagesOfPage)
      .select('message.messageThreadId', 'messageThreadId')
      .addSelect('COUNT(DISTINCT message.id)', 'messageCount')
      .addSelect(
        '(ARRAY_AGG(message.subject ORDER BY message.receivedAt ASC NULLS LAST, message.id ASC))[1]',
        'firstSubject',
      )
      .groupBy('message.messageThreadId')
      .getRawMany<MyThreadStatsRow>();
  }

  async findOwnLastMessages(ownMessagesOfPage: {
    messageThreadIds: string[];
    messageChannelIds: string[];
  }): Promise<MyMessageRow[]> {
    return this.trashedMessagesOfPage(ownMessagesOfPage)
      .select('message.id', 'id')
      .addSelect('message.messageThreadId', 'messageThreadId')
      .addSelect('message.subject', 'subject')
      .addSelect(`LEFT(message.text, ${TRASH_TEXT_READ_LENGTH})`, 'text')
      .addSelect('message.receivedAt', 'receivedAt')
      .addSelect('message.isDraft', 'isDraft')
      .addSelect('association.direction', 'direction')
      .addSelect('association.messageChannelId', 'messageChannelId')
      .distinctOn(['message.messageThreadId'])
      .orderBy('message.messageThreadId', 'ASC')
      .addOrderBy('message.receivedAt', 'DESC', 'NULLS LAST')
      .addOrderBy('message.id', 'DESC')
      .getRawMany<MyMessageRow>();
  }

  private trashedMessagesOfPage({
    messageThreadIds,
    messageChannelIds,
  }: {
    messageThreadIds: string[];
    messageChannelIds: string[];
  }): WorkspaceSelectQueryBuilder {
    return this.workspaceOrmManager
      .getRepositoryWithoutPermissionChecks<MessageWorkspaceEntity>('message')
      .createQueryBuilder('message')
      .withDeleted()
      .innerJoin('message.messageChannelMessageAssociations', 'association')
      .andWhere('message.deletedAt IS NULL')
      .andWhere('association.deletedAt IS NOT NULL')
      .andWhere('message.messageThreadId IN (:...messageThreadIds)', {
        messageThreadIds,
      })
      .andWhere('association.messageChannelId IN (:...ownChannelIds)', {
        ownChannelIds: messageChannelIds,
      }) as WorkspaceSelectQueryBuilder;
  }
}
