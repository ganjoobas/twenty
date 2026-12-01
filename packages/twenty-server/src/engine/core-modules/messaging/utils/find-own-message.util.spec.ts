import { findOwnMessage } from 'src/engine/core-modules/messaging/utils/find-own-message.util';

type Row = {
  messageId: string;
  messageChannelId: string;
  associationDeletedAt: Date | null;
  messageDeletedAt: Date | null;
  threadDeletedAt: Date | null;
  text: string;
};

// Evaluates the conditions findOwnMessage sets, as the database would
const buildRepository = (rows: Row[]) => ({
  createQueryBuilder: () => {
    const conditions: string[] = [];
    const parameters: Record<string, unknown> = {};
    let withDeleted = false;
    const builder = {
      withDeleted: () => {
        withDeleted = true;

        return builder;
      },
      select: () => builder,
      addSelect: () => builder,
      innerJoin: () => builder,
      limit: () => builder,
      andWhere: (condition: string, values?: Record<string, unknown>) => {
        conditions.push(condition);
        Object.assign(parameters, values ?? {});

        return builder;
      },
      getRawOne: async () => {
        const row = rows.find(
          (candidate) =>
            candidate.messageId === parameters.messageId &&
            (parameters.ownChannelIds as string[]).includes(
              candidate.messageChannelId,
            ) &&
            (withDeleted || candidate.associationDeletedAt === null) &&
            (!conditions.includes('message.deletedAt IS NULL') ||
              candidate.messageDeletedAt === null) &&
            (!conditions.includes('messageThread.deletedAt IS NULL') ||
              candidate.threadDeletedAt === null),
        );

        return row ? { text: row.text, subject: null } : undefined;
      },
    };

    return builder;
  },
});

const row = (overrides: Partial<Row>): Row => ({
  messageId: 'message-1',
  messageChannelId: 'own',
  associationDeletedAt: null,
  messageDeletedAt: null,
  threadDeletedAt: null,
  text: 'Hello',
  ...overrides,
});

const find = (rows: Row[]) =>
  findOwnMessage(buildRepository(rows) as never, {
    messageId: 'message-1',
    messageChannelIds: ['own'],
  });

describe('findOwnMessage', () => {
  it('should find a message linked to an own mailbox', async () => {
    expect(await find([row({})])).toEqual({ text: 'Hello', subject: null });
  });

  it('should not find a message linked only to a colleague mailbox', async () => {
    expect(await find([row({ messageChannelId: 'colleague' })])).toBeNull();
  });

  it('should find a message whose own link is in «Корзина»', async () => {
    expect(
      await find([row({ associationDeletedAt: new Date() })]),
    ).not.toBeNull();
  });

  it('should not find a deleted message or one of a deleted thread', async () => {
    expect(await find([row({ messageDeletedAt: new Date() })])).toBeNull();
    expect(await find([row({ threadDeletedAt: new Date() })])).toBeNull();
  });

  it('should not ask anything without own mailboxes', async () => {
    expect(
      await findOwnMessage({} as never, {
        messageId: 'message-1',
        messageChannelIds: [],
      }),
    ).toBeNull();
  });
});
