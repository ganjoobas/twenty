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
  isToSelf: false,
  channel: null,
};

const TITLES = { toSelfTitle: 'To myself', noSubjectTitle: '(no subject)' };

describe('toWschatTimelineThread', () => {
  it('should show the other party and open for its owner', () => {
    expect(toWschatTimelineThread(THREAD, TITLES)).toMatchObject({
      id: 'thread-1',
      visibility: MessageChannelVisibility.SHARE_EVERYTHING,
      firstParticipant: { displayName: 'Anna Petrova' },
      lastTwoParticipants: [],
      participantCount: 1,
      subject: 'Offer',
      lastMessageBody: 'Thanks',
    });
  });

  it('should name a message to oneself instead of leaving the sender empty', () => {
    expect(
      toWschatTimelineThread(
        { ...THREAD, counterpart: null, counterpartCount: 0, isToSelf: true },
        TITLES,
      ).firstParticipant,
    ).toMatchObject({ displayName: 'To myself', handle: '' });
  });

  it('should keep an empty sender when nobody is known', () => {
    expect(
      toWschatTimelineThread(
        { ...THREAD, counterpart: null, counterpartCount: 0 },
        TITLES,
      ).firstParticipant,
    ).toMatchObject({ displayName: '', handle: '' });
  });

  it('should show a placeholder for a message without a subject and keep its text', () => {
    for (const subject of ['', '   ']) {
      expect(
        toWschatTimelineThread({ ...THREAD, subject }, TITLES),
      ).toMatchObject({ subject: '(no subject)', lastMessageBody: 'Thanks' });
    }
  });
});
