import { MockedProvider } from '@apollo/client/testing/react';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, screen } from '@testing-library/react';
import { FIELD_RESTRICTED_ADDITIONAL_PERMISSIONS_REQUIRED } from 'twenty-shared/constants';
import { MessageParticipantRole } from 'twenty-shared/types';

import { EmailThreadMessage } from '@/activities/emails/components/EmailThreadMessage';
import { type EmailThreadMessageParticipant } from '@/activities/emails/types/EmailThreadMessageParticipant';
import { type EmailThreadMessageWithSender } from '@/activities/emails/types/EmailThreadMessageWithSender';
import { GET_MY_MAIL_TRANSLATOR } from '@/wschat/graphql/myMailTranslator';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const SENDER = {
  id: 'sender-id',
  role: MessageParticipantRole.FROM,
  displayName: 'Ada Lovelace',
  handle: 'ada@example.com',
} as EmailThreadMessageParticipant;

const TRANSLATOR_MOCK = {
  request: { query: GET_MY_MAIL_TRANSLATOR },
  result: {
    data: {
      getMyMailTranslator: {
        __typename: 'MyMailTranslator',
        enabled: true,
        reason: null,
        viewerLanguage: 'ru',
        suggestedLanguages: ['en'],
        languages: [
          {
            __typename: 'MyMailTranslatorLanguage',
            code: 'ru',
            name: 'Русский',
          },
          {
            __typename: 'MyMailTranslatorLanguage',
            code: 'en',
            name: 'English',
          },
        ],
      },
    },
  },
};

let messageCount = 0;

const buildMessage = (
  overrides: Partial<EmailThreadMessageWithSender> = {},
): EmailThreadMessageWithSender =>
  ({
    id: `thread-message-${(messageCount += 1)}`,
    text: 'I came across your recent article and would like to talk.',
    receivedAt: null,
    subject: 'Hello',
    headerMessageId: 'header-message-id',
    messageThreadId: 'thread-id',
    messageThread: { id: 'thread-id' },
    isDraft: false,
    messageParticipants: [SENDER],
    sender: SENDER,
    ...overrides,
  }) as EmailThreadMessageWithSender;

const renderMessage = (
  message: EmailThreadMessageWithSender,
  isExpanded: boolean,
) =>
  render(
    <MockedProvider mocks={[TRANSLATOR_MOCK]}>
      <I18nProvider i18n={i18n}>
        <EmailThreadMessage
          message={message}
          isExpanded={isExpanded}
          onDraftClick={jest.fn()}
        />
      </I18nProvider>
    </MockedProvider>,
  );

// The real panel inside the real message, the translator answered by a mocked server
describe('EmailThreadMessage with the translator', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  beforeEach(() => localStorage.clear());

  it('should offer the translation over an open message', async () => {
    renderMessage(buildMessage(), true);

    expect(
      await screen.findByRole('button', { name: 'Перевести → Русский' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'I came across your recent article and would like to talk.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['a collapsed message', {}, false],
    ['a draft', { isDraft: true }, true],
    ['a message without text', { text: null as unknown as string }, true],
  ])('should offer nothing on %s', async (_, overrides, isExpanded) => {
    renderMessage(buildMessage(overrides), isExpanded);

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(
      screen.queryByRole('button', { name: 'Перевести → Русский' }),
    ).not.toBeInTheDocument();
  });

  it('should offer nothing on a message the viewer may not read', async () => {
    renderMessage(
      buildMessage({ text: FIELD_RESTRICTED_ADDITIONAL_PERMISSIONS_REQUIRED }),
      true,
    );

    expect(await screen.findByText('Не опубликовано')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(
      screen.queryByRole('button', { name: 'Перевести → Русский' }),
    ).not.toBeInTheDocument();
  });
});
