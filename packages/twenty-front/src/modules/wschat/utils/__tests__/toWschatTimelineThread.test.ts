import { toWschatTimelineThread } from '@/wschat/utils/toWschatTimelineThread';
import { MessageChannelVisibility } from '~/generated/graphql';

const THREAD = {
  id: 'thread-1',
  subject: 'Offer',
  lastMessageBody: 'Thanks',
  lastMessageReceivedAt: '2026-11-30T10:00:00.000Z',
  lastMessageDirection: 'OUTGOING' as const,
  lastMessageIsDraft: false,
  numberOfMessagesInThread: 2,
  counterpart: {
    displayName: 'Anna Petrova',
    firstName: 'Anna',
    lastName: 'Petrova',
    avatarUrl: '',
    handle: 'anna@client.com',
    personId: 'person-1',
    workspaceMemberId: null,
  },
  counterpartCount: 1,
  channel: null,
};

describe('toWschatTimelineThread', () => {
  it('should show the other party and open for its owner', () => {
    expect(toWschatTimelineThread(THREAD)).toMatchObject({
      id: 'thread-1',
      visibility: MessageChannelVisibility.SHARE_EVERYTHING,
      firstParticipant: { displayName: 'Anna Petrova' },
      lastTwoParticipants: [],
      participantCount: 1,
      subject: 'Offer',
      lastMessageBody: 'Thanks',
    });
  });

  it('should keep a row for a message to oneself', () => {
    expect(
      toWschatTimelineThread({
        ...THREAD,
        counterpart: null,
        counterpartCount: 0,
      }).firstParticipant,
    ).toMatchObject({ displayName: '', handle: '' });
  });
});
