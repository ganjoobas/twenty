import { MessageParticipantRole } from 'twenty-shared/types';

import {
  buildMyTimelineThreads,
  MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH,
  type MyMessageParticipantRow,
  type MyMessageRow,
  pickMyTimelineThreadCounterparts,
} from 'src/engine/core-modules/messaging/utils/build-my-timeline-threads.util';

const OWN_HANDLES = new Set(['me@company.com', 'sales@company.com']);

const participant = (
  role: MessageParticipantRole,
  handle: string,
  overrides: Partial<MyMessageParticipantRow> = {},
): MyMessageParticipantRow => ({
  messageId: 'message',
  role,
  handle,
  displayName: null,
  personId: null,
  workspaceMemberId: null,
  personFirstName: null,
  personLastName: null,
  memberFirstName: null,
  memberLastName: null,
  ...overrides,
});

const message = (overrides: Partial<MyMessageRow>): MyMessageRow => ({
  id: 'message',
  messageThreadId: 'thread',
  messageChannelId: 'channel',
  subject: 'Subject',
  text: 'Body',
  receivedAt: new Date('2026-11-30T10:00:00Z'),
  isDraft: false,
  direction: 'INCOMING',
  ...overrides,
});

describe('pickMyTimelineThreadCounterparts', () => {
  it('should take the sender of an incoming message, never me', () => {
    const counterparts = pickMyTimelineThreadCounterparts({
      direction: 'INCOMING',
      ownHandles: OWN_HANDLES,
      participants: [
        participant(MessageParticipantRole.TO, 'ME@company.com'),
        participant(MessageParticipantRole.CC, 'boss@client.com'),
        participant(MessageParticipantRole.FROM, 'client@client.com'),
      ],
    });

    expect(counterparts.map(({ handle }) => handle)).toEqual([
      'client@client.com',
      'boss@client.com',
    ]);
  });

  it('should take recipients of an outgoing message, my aliases excluded', () => {
    const counterparts = pickMyTimelineThreadCounterparts({
      direction: 'OUTGOING',
      ownHandles: OWN_HANDLES,
      participants: [
        participant(MessageParticipantRole.FROM, 'sales@company.com'),
        participant(MessageParticipantRole.CC, 'cc@client.com'),
        participant(MessageParticipantRole.TO, 'to@client.com'),
        participant(MessageParticipantRole.TO, 'TO@client.com'),
      ],
    });

    expect(counterparts.map(({ handle }) => handle)).toEqual([
      'to@client.com',
      'cc@client.com',
    ]);
  });

  it('should find nobody on a message to myself', () => {
    expect(
      pickMyTimelineThreadCounterparts({
        direction: 'OUTGOING',
        ownHandles: OWN_HANDLES,
        participants: [
          participant(MessageParticipantRole.FROM, 'me@company.com'),
          participant(MessageParticipantRole.TO, 'sales@company.com'),
        ],
      }),
    ).toEqual([]);
  });
});

describe('buildMyTimelineThreads', () => {
  it('should keep the page order, take counts and the first subject from stats and name the person', () => {
    const threads = buildMyTimelineThreads({
      messageThreadIds: ['thread-b', 'thread-a'],
      // COUNT arrives as a string; thread-a has no stats row, as if counted as one
      stats: [
        { messageThreadId: 'thread-b', messageCount: '2', firstSubject: 'Old' },
      ],
      lastMessages: [
        message({ id: 'a1', messageThreadId: 'thread-a' }),
        message({
          id: 'b2',
          messageThreadId: 'thread-b',
          subject: 'Re: Old',
          text: 'x'.repeat(MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH + 10),
          receivedAt: '2026-11-02T10:00:00Z',
          isDraft: true,
          direction: 'OUTGOING',
        }),
      ],
      participants: [
        participant(MessageParticipantRole.FROM, 'client@client.com', {
          messageId: 'a1',
          personId: 'person-1',
          personFirstName: 'Anna',
          personLastName: 'Petrova',
          displayName: 'A. P.',
        }),
      ],
      ownHandles: OWN_HANDLES,
      channelByMessageChannelId: new Map(),
    });

    expect(threads.map(({ id }) => id)).toEqual(['thread-b', 'thread-a']);
    expect(threads[0]).toMatchObject({
      subject: 'Old',
      numberOfMessagesInThread: 2,
      lastMessageDirection: 'OUTGOING',
      lastMessageIsDraft: true,
      counterpart: null,
      counterpartCount: 0,
      channel: null,
    });
    expect(threads[0].lastMessageBody).toHaveLength(
      MY_TIMELINE_THREAD_PREVIEW_MAX_LENGTH + 1,
    );
    expect(threads[1]).toMatchObject({
      numberOfMessagesInThread: 1,
      counterpart: {
        personId: 'person-1',
        displayName: 'Anna Petrova',
        handle: 'client@client.com',
      },
    });
  });

  it('should mark a message whose every address is mine as to myself, and only that one', () => {
    const build = (participants: MyMessageParticipantRow[]) =>
      buildMyTimelineThreads({
        messageThreadIds: ['thread'],
        stats: [],
        lastMessages: [message({ direction: 'OUTGOING' })],
        participants,
        ownHandles: OWN_HANDLES,
        channelByMessageChannelId: new Map(),
      })[0];

    expect(
      build([
        participant(MessageParticipantRole.FROM, 'me@company.com'),
        participant(MessageParticipantRole.TO, 'Sales@Company.com '),
      ]),
    ).toMatchObject({ isToSelf: true, counterpart: null });
    expect(
      build([
        participant(MessageParticipantRole.FROM, 'me@company.com'),
        participant(MessageParticipantRole.TO, 'client@client.com'),
      ]).isToSelf,
    ).toBe(false);
    // Nobody recorded at all, or a draft with only its sender, is not "to myself"
    expect(build([]).isToSelf).toBe(false);
    expect(
      build([participant(MessageParticipantRole.FROM, 'me@company.com')])
        .isToSelf,
    ).toBe(false);
    expect(
      build([participant(MessageParticipantRole.CC, 'sales@company.com')])
        .isToSelf,
    ).toBe(true);
  });

  it('should drop a thread with no own message left', () => {
    expect(
      buildMyTimelineThreads({
        messageThreadIds: ['thread-gone'],
        stats: [],
        lastMessages: [],
        participants: [],
        ownHandles: OWN_HANDLES,
        channelByMessageChannelId: new Map(),
      }),
    ).toEqual([]);
  });
});
