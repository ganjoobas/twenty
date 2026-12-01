import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode } from 'react';

import { type EmailThreadMessageWithSender } from '@/activities/emails/types/EmailThreadMessageWithSender';
import { WschatMailTranslate } from '@/wschat/components/WschatMailTranslate';
import { type WschatMailTranslator } from '@/wschat/types/WschatMailTranslator';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const mockTranslateMessage = jest.fn();
const mockTranslateDraft = jest.fn();
const DEFAULT_TRANSLATOR: WschatMailTranslator = {
  enabled: true,
  reason: null,
  viewerLanguage: 'ru',
  suggestedLanguages: ['en'],
  languages: [
    { code: 'ru', name: 'Русский' },
    { code: 'en', name: 'English' },
    { code: 'de', name: 'Deutsch' },
  ],
};
const mockTranslator: { current: WschatMailTranslator } = {
  current: DEFAULT_TRANSLATOR,
};

jest.mock('@/wschat/hooks/useWschatMailTranslator', () => ({
  useWschatMailTranslator: () => ({
    translator: mockTranslator.current,
    getLanguageName: (code: string) =>
      mockTranslator.current.languages.find(
        (language) => language.code === code,
      )?.name ?? code,
  }),
}));

jest.mock('@/wschat/hooks/useWschatMailTranslationRequests', () => ({
  useWschatMailTranslationRequests: () => ({
    translateMessage: mockTranslateMessage,
    translateDraft: mockTranslateDraft,
  }),
}));

jest.mock('@/activities/emails/components/EmailThreadMessageBody', () => ({
  EmailThreadMessageBody: ({ body }: { body: string }) => (
    <div data-testid="body">{body}</div>
  ),
}));

// The app's dropdown, reduced to its trigger and one button per language
jest.mock('@/wschat/components/WschatMailTranslateLanguageMenu', () => ({
  WschatMailTranslateLanguageMenu: ({
    clickableComponent,
    languages,
    onSelect,
  }: {
    clickableComponent: ReactNode;
    languages: { code: string; name: string }[];
    onSelect: (code: string) => void;
  }) => (
    <div>
      {clickableComponent}
      {languages.map((language) => (
        <button
          key={language.code}
          type="button"
          onClick={() => onSelect(language.code)}
        >
          {`menu ${language.name}`}
        </button>
      ))}
    </div>
  ),
}));

let messageCount = 0;

const buildMessage = (
  overrides: Partial<EmailThreadMessageWithSender> = {},
): EmailThreadMessageWithSender =>
  ({
    id: `message-${(messageCount += 1)}`,
    text: 'Hello, we would like to order your product.',
    subject: 'Order',
    ...overrides,
  }) as EmailThreadMessageWithSender;

const renderTranslate = (message: EmailThreadMessageWithSender) =>
  render(
    <I18nProvider i18n={i18n}>
      <WschatMailTranslate message={message} />
    </I18nProvider>,
  );

const TRANSLATION = {
  language: 'en',
  to: 'ru',
  text: 'Здравствуйте, мы хотим заказать ваш товар.',
  subject: 'Заказ',
  truncated: false,
  same: false,
};

describe('WschatMailTranslate in Russian', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  beforeEach(() => {
    mockTranslateMessage.mockReset();
    mockTranslateDraft.mockReset();
    localStorage.clear();
    mockTranslator.current = DEFAULT_TRANSLATOR;
  });

  it('should translate into the reader language and toggle back to the original', async () => {
    let answer: (value: typeof TRANSLATION) => void = () => undefined;

    mockTranslateMessage.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const message = buildMessage();

    renderTranslate(message);

    await userEvent.click(
      screen.getByRole('button', { name: 'Перевести → Русский' }),
    );

    expect(mockTranslateMessage).toHaveBeenCalledWith({
      messageId: message.id,
      to: 'ru',
      onlyStored: false,
    });
    expect(screen.getByText('Переводим…')).toBeInTheDocument();

    answer(TRANSLATION);

    await waitFor(() =>
      expect(screen.getByTestId('body')).toHaveTextContent(
        'Тема: Заказ Здравствуйте, мы хотим заказать ваш товар.',
      ),
    );
    expect(screen.getByText('Перевод')).toBeInTheDocument();
    expect(screen.getByText('· Русский')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Показать оригинал' }),
    );
    expect(screen.getByTestId('body')).toHaveTextContent(message.text);

    await userEvent.click(
      screen.getByRole('button', { name: 'Показать перевод' }),
    );
    expect(screen.getByTestId('body')).toHaveTextContent('Здравствуйте');
  });

  it('should translate into another language from the menu and note a long message', async () => {
    mockTranslateMessage.mockResolvedValue({
      ...TRANSLATION,
      to: 'de',
      subject: 'Order',
      text: 'Hallo',
      truncated: true,
    });

    renderTranslate(buildMessage());

    await userEvent.click(screen.getByRole('button', { name: 'menu Deutsch' }));

    await waitFor(() =>
      expect(screen.getByTestId('body')).toHaveTextContent(/^Hallo$/),
    );
    expect(
      screen.getByText('Письмо длинное — переведено начало.'),
    ).toBeInTheDocument();
  });

  it('should say when the message is already in that language', async () => {
    mockTranslateMessage.mockResolvedValue({
      ...TRANSLATION,
      language: 'ru',
      same: true,
      text: 'Hello, we would like to order your product.',
    });

    renderTranslate(buildMessage());

    await userEvent.click(
      screen.getByRole('button', { name: 'Перевести → Русский' }),
    );

    expect(
      await screen.findByText('Письмо уже на этом языке (Русский).'),
    ).toBeInTheDocument();
  });

  it('should show WSChat phrase on a refusal and a plain one when offline', async () => {
    const { CombinedGraphQLErrors } = jest.requireActual(
      '@apollo/client/errors',
    );

    mockTranslateMessage.mockRejectedValueOnce(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Пополните баланс ИИ в WSChat.',
            extensions: { subCode: 'WSCHAT_TRANSLATOR_REFUSED' },
          },
        ],
      }),
    );
    mockTranslateMessage.mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    );

    renderTranslate(buildMessage());

    const clickTranslate = () =>
      userEvent.click(
        screen.getByRole('button', { name: 'Перевести → Русский' }),
      );

    await clickTranslate();
    expect(
      await screen.findByText('Пополните баланс ИИ в WSChat.'),
    ).toBeInTheDocument();

    await clickTranslate();
    expect(
      await screen.findByText('Нет связи с сервером — перевод не получился.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['the translator is off', { enabled: false }, 'Hello there, friends'],
    ['the message is in the reader language', {}, 'Здравствуйте, коллеги'],
    ['the message has no words', {}, 'https://example.com/a'],
  ])('should offer nothing when %s', (_, translator, text) => {
    mockTranslator.current = { ...DEFAULT_TRANSLATOR, ...translator };

    renderTranslate(buildMessage({ text }));

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('body')).toHaveTextContent(text);
    expect(mockTranslateMessage).not.toHaveBeenCalled();
  });

  it('should ask only for a stored translation of a message translated before', async () => {
    const remembered = buildMessage();

    localStorage.setItem(
      'wschat.mail.translatedMessages',
      JSON.stringify([[remembered.id, 'ru']]),
    );
    mockTranslateMessage.mockResolvedValue(TRANSLATION);

    renderTranslate(buildMessage());
    expect(mockTranslateMessage).not.toHaveBeenCalled();

    renderTranslate(remembered);

    await waitFor(() =>
      expect(mockTranslateMessage).toHaveBeenCalledWith({
        messageId: remembered.id,
        to: 'ru',
        onlyStored: true,
      }),
    );
    expect(mockTranslateMessage).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/Здравствуйте, мы хотим/),
    ).toBeInTheDocument();
  });

  it('should translate the shown text of a message from a colleague mailbox, kept for the tab only', async () => {
    mockTranslateMessage.mockResolvedValue(null);
    mockTranslateDraft.mockResolvedValue(TRANSLATION);
    const message = buildMessage();

    renderTranslate(message);

    await userEvent.click(
      screen.getByRole('button', { name: 'Перевести → Русский' }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('body')).toHaveTextContent('Здравствуйте'),
    );
    expect(mockTranslateDraft).toHaveBeenCalledWith({
      text: message.text,
      subject: 'Order',
      to: 'ru',
    });
    expect(localStorage.getItem('wschat.mail.translatedMessages')).toBeNull();
  });

  it('should not translate the shown text when only a stored translation was asked for', async () => {
    const remembered = buildMessage();

    localStorage.setItem(
      'wschat.mail.translatedMessages',
      JSON.stringify([[remembered.id, 'ru']]),
    );
    mockTranslateMessage.mockResolvedValue(null);

    renderTranslate(remembered);

    await waitFor(() => expect(mockTranslateMessage).toHaveBeenCalledTimes(1));
    expect(mockTranslateDraft).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Перевести → Русский' }),
    ).toBeInTheDocument();
  });

  it('should not fail on a message without text', () => {
    renderTranslate(buildMessage({ text: null as unknown as string }));

    expect(screen.getByTestId('body')).toHaveTextContent('');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('should not let a late stored translation replace the one the person asked for', async () => {
    const message = buildMessage();
    let answerStored: (value: unknown) => void = () => undefined;

    localStorage.setItem(
      'wschat.mail.translatedMessages',
      JSON.stringify([[message.id, 'ru']]),
    );
    mockTranslateMessage
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerStored = resolve;
        }),
      )
      .mockResolvedValueOnce({
        ...TRANSLATION,
        to: 'de',
        subject: 'Order',
        text: 'Hallo',
      });

    renderTranslate(message);

    await userEvent.click(screen.getByRole('button', { name: 'menu Deutsch' }));
    await waitFor(() =>
      expect(screen.getByTestId('body')).toHaveTextContent(/^Hallo$/),
    );

    await act(async () => answerStored(TRANSLATION));

    expect(screen.getByTestId('body')).toHaveTextContent(/^Hallo$/);
    expect(localStorage.getItem('wschat.mail.translatedMessages')).toBe(
      JSON.stringify([[message.id, 'de']]),
    );
  });

  it('should keep a running request when the message is collapsed and opened again', async () => {
    const message = buildMessage();

    mockTranslateMessage.mockReturnValue(new Promise(() => undefined));
    const { unmount } = renderTranslate(message);

    await userEvent.click(
      screen.getByRole('button', { name: 'Перевести → Русский' }),
    );
    unmount();

    renderTranslate(message);

    expect(screen.getByText('Переводим…')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Перевести → Русский' }),
    ).not.toBeInTheDocument();
    expect(mockTranslateMessage).toHaveBeenCalledTimes(1);
  });

  it('should ask for a stored translation once, however often the message is opened', async () => {
    const message = buildMessage();

    localStorage.setItem(
      'wschat.mail.translatedMessages',
      JSON.stringify([[message.id, 'ru']]),
    );
    mockTranslateMessage.mockReturnValue(new Promise(() => undefined));

    const first = renderTranslate(message);

    first.unmount();
    renderTranslate(message);
    await act(async () => undefined);

    expect(mockTranslateMessage).toHaveBeenCalledTimes(1);
  });

  it('should forget a message whose stored translation is gone', async () => {
    const message = buildMessage();

    localStorage.setItem(
      'wschat.mail.translatedMessages',
      JSON.stringify([[message.id, 'ru']]),
    );
    mockTranslateMessage.mockResolvedValue(null);

    renderTranslate(message);

    await waitFor(() =>
      expect(localStorage.getItem('wschat.mail.translatedMessages')).toBe('[]'),
    );
  });

  it('should name a reader language missing from the list by its code', () => {
    mockTranslator.current = {
      ...DEFAULT_TRANSLATOR,
      viewerLanguage: 'ky',
      languages: [],
    };

    renderTranslate(buildMessage());

    expect(
      screen.getByRole('button', { name: 'Перевести → ky' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Другой язык' }),
    ).not.toBeInTheDocument();
  });

  it('should keep a translation when the message is opened again', async () => {
    mockTranslateMessage.mockResolvedValue(TRANSLATION);
    const message = buildMessage();
    const { unmount } = renderTranslate(message);

    await userEvent.click(
      screen.getByRole('button', { name: 'Перевести → Русский' }),
    );
    await screen.findByText('Перевод');
    unmount();

    renderTranslate(message);

    expect(screen.getByTestId('body')).toHaveTextContent('Здравствуйте');
    expect(mockTranslateMessage).toHaveBeenCalledTimes(1);
  });
});
