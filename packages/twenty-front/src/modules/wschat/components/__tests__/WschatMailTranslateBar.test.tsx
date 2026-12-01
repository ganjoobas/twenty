import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getDefaultStore } from 'jotai';
import { type ReactNode, useState } from 'react';

import { useEmailComposerState } from '@/activities/emails/hooks/useEmailComposerState';
import { emailComposerDraftFamilyState } from '@/activities/emails/states/emailComposerDraftFamilyState';
import { type EmailDraftPrefill } from '@/activities/emails/types/EmailDraftPrefill';
import { serializePlainTextAsAdvancedTextEditorDocument } from '@/advanced-text-editor/utils/serializePlainTextAsAdvancedTextEditorDocument';
import { WschatMailTranslateBar } from '@/wschat/components/WschatMailTranslateBar';
import { wschatMailSourceLanguageFamilyState } from '@/wschat/states/wschatMailSourceLanguageFamilyState';
import { type WschatMailTranslator } from '@/wschat/types/WschatMailTranslator';
import { buildWschatMailTranslatedDraft } from '@/wschat/utils/buildWschatMailTranslatedDraft';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const mockTranslateDraft = jest.fn();
const mockSendEmail = jest.fn();
const DEFAULT_TRANSLATOR: WschatMailTranslator = {
  enabled: true,
  reason: null,
  viewerLanguage: 'ru',
  suggestedLanguages: ['ky', 'en'],
  languages: [
    { code: 'ru', name: 'Русский' },
    { code: 'en', name: 'English' },
    { code: 'ky', name: 'Кыргызча' },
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
    translateDraft: mockTranslateDraft,
  }),
}));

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

// The upstream composer state runs for real; only its network and flags are stood in for
jest.mock('@/activities/emails/hooks/useSendEmail', () => ({
  useSendEmail: () => ({ sendEmail: mockSendEmail, loading: false }),
}));

jest.mock('@/activities/emails/hooks/useSendAppChannelMessage', () => ({
  useSendAppChannelMessage: () => ({ sendAppChannelMessage: jest.fn() }),
}));

jest.mock('@/workspace/hooks/useIsFeatureEnabled', () => ({
  useIsFeatureEnabled: () => false,
}));

jest.mock('twenty-ui/components/feedback', () => ({
  useToast: () => ({ enqueueToast: jest.fn() }),
}));

const IMAGE = { type: 'image', attrs: { src: 'https://example.com/a.png' } };

// A formatted body with a picture: bold text, as the editor stores it
const FORMATTED_BODY = JSON.stringify({
  type: 'doc',
  attrs: { schemaVersion: 1 },
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Добрый день', marks: [{ type: 'bold' }] },
      ],
    },
    IMAGE,
    { type: 'paragraph', content: [{ type: 'text', text: 'Жду ответа' }] },
  ],
});
const SOURCE_TEXT = 'Добрый день\n\nЖду ответа';
const TRANSLATED_TEXT = 'Good afternoon\n\nWaiting for your answer';
const TRANSLATED_BODY = buildWschatMailTranslatedDraft(TRANSLATED_TEXT, [
  IMAGE,
]);

const DRAFT_KEY = 'member-1:thread-1';
const store = getDefaultStore();
const draftAtom = () => emailComposerDraftFamilyState.getAtom(DRAFT_KEY, null);

const composer: {
  body: string;
  subject: string;
  setBody: (body: string) => void;
  setSubject: (subject: string) => void;
} = {
  body: '',
  subject: '',
  setBody: () => undefined,
  setSubject: () => undefined,
};

type ComposerProps = {
  draftKey?: string;
  draftPrefill?: EmailDraftPrefill | null;
  threadId?: string;
  defaultSubject: string;
  onClose: () => void;
};

const Composer = ({
  draftKey,
  draftPrefill,
  threadId,
  defaultSubject,
  onClose,
}: ComposerProps) => {
  const composerState = useEmailComposerState({
    connectedAccountId: 'account-1',
    defaultTo: 'ada@example.com',
    defaultSubject,
    draftPrefill,
    draftKey,
    onSent: onClose,
  });

  Object.assign(composer, {
    body: composerState.body,
    subject: composerState.subject,
    setBody: composerState.setBody,
    setSubject: composerState.setSubject,
  });

  return (
    <>
      <WschatMailTranslateBar
        composerState={composerState}
        replyContext={
          threadId === undefined ? undefined : { threadId, draftKey }
        }
      />
      <button type="button" onClick={composerState.handleSend}>
        send
      </button>
      {/* As EmailThreadComposer's «Cancel reply»: dropped and closed in one handler */}
      <button
        type="button"
        onClick={() => {
          composerState.discardDraft();
          onClose();
        }}
      >
        cancel
      </button>
    </>
  );
};

type ThreadProps = Omit<ComposerProps, 'onClose'>;

// The thread widget: the composer opens and closes, the draft outlives it
const Thread = ({
  draftKey,
  draftPrefill,
  threadId,
  defaultSubject,
}: ThreadProps) => {
  const [isOpen, setIsOpen] = useState(true);

  return isOpen ? (
    <Composer
      draftKey={draftKey}
      draftPrefill={draftPrefill}
      threadId={threadId}
      defaultSubject={defaultSubject}
      onClose={() => setIsOpen(false)}
    />
  ) : (
    <button type="button" onClick={() => setIsOpen(true)}>
      reply
    </button>
  );
};

const renderThread = (props: ThreadProps) =>
  render(
    <I18nProvider i18n={i18n}>
      <Thread
        draftKey={props.draftKey}
        draftPrefill={props.draftPrefill}
        threadId={props.threadId}
        defaultSubject={props.defaultSubject}
      />
    </I18nProvider>,
  );

const renderReply = () =>
  renderThread({
    draftKey: DRAFT_KEY,
    threadId: 'thread-1',
    defaultSubject: 'Re: Заказ',
  });

const renderNewMessage = (subject = 'Предложение') =>
  renderThread({ defaultSubject: subject });

const typeBody = (body: string) => act(() => composer.setBody(body));

const translated = (overrides: Record<string, unknown> = {}) => ({
  language: 'ru',
  to: 'en',
  text: TRANSLATED_TEXT,
  subject: 'Offer',
  truncated: false,
  same: false,
  ...overrides,
});

const deferred = () => {
  let resolve: (value: unknown) => void = () => undefined;
  const promise = new Promise((done) => {
    resolve = done;
  });

  return { promise, resolve };
};

const clickChip = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));

describe('WschatMailTranslateBar in Russian', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  beforeEach(() => {
    mockTranslateDraft.mockReset();
    mockSendEmail.mockReset();
    mockSendEmail.mockResolvedValue({ success: true, messageThreadId: null });
    mockTranslator.current = DEFAULT_TRANSLATOR;
    sessionStorage.clear();
    store.set(draftAtom(), null);
    store.set(
      wschatMailSourceLanguageFamilyState.getAtom('thread-1', null),
      'de',
    );
  });

  it('should offer the language of the thread first, inactive on an empty text', async () => {
    renderReply();

    const chips = await screen.findAllByRole('button', { name: /^→ / });

    expect(chips.map((chip) => chip.textContent)).toEqual([
      '→ Deutsch',
      '→ Кыргызча',
      '→ English',
    ]);
    expect(chips.every((chip) => chip.hasAttribute('disabled'))).toBe(true);
  });

  it('should offer no thread language on a new message', async () => {
    renderNewMessage();
    typeBody(FORMATTED_BODY);

    const chips = await screen.findAllByRole('button', { name: /^→ / });

    expect(chips.map((chip) => chip.textContent)).toEqual([
      '→ Кыргызча',
      '→ English',
    ]);
  });

  it('should translate a new message with its subject, keep the picture, and give the own text back', async () => {
    mockTranslateDraft.mockResolvedValue(translated());
    renderNewMessage();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');

    expect(mockTranslateDraft).toHaveBeenCalledWith({
      text: SOURCE_TEXT,
      subject: 'Предложение',
      to: 'en',
    });
    await screen.findByText('Перевод');
    expect(screen.getByText('· English')).toBeInTheDocument();
    expect(composer.body).toBe(TRANSLATED_BODY);
    expect(JSON.parse(composer.body).content).toHaveLength(3);
    expect(composer.subject).toBe('Offer');

    await clickChip('Вернуть мой текст');

    expect(composer.body).toBe(FORMATTED_BODY);
    expect(composer.subject).toBe('Предложение');
    expect(screen.queryByText('Перевод')).not.toBeInTheDocument();
  });

  it('should show the chips and the language menu on one line before any translation', async () => {
    renderReply();
    typeBody(FORMATTED_BODY);

    expect(await screen.findAllByRole('button', { name: /^→ / })).toHaveLength(
      3,
    );
    expect(
      screen.getByRole('button', { name: 'Другой язык' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Перевод')).not.toBeInTheDocument();
  });

  it('should show «Переводим…» in place of the chips with the menu inactive', async () => {
    mockTranslateDraft.mockReturnValue(new Promise(() => undefined));
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');

    expect(screen.getByText('Переводим…')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /^→ / })).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Другой язык' })).toBeDisabled();
  });

  it('should put the translation, the restore and the menu in place of the chips, and translate again from the menu', async () => {
    mockTranslateDraft
      .mockResolvedValueOnce(translated({ subject: null }))
      .mockResolvedValueOnce(
        translated({ subject: null, to: 'de', text: 'Guten Tag' }),
      );
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('Перевод');

    expect(screen.queryAllByRole('button', { name: /^→ / })).toHaveLength(0);
    expect(screen.getByText('· English')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Вернуть мой текст' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Другой язык' }),
    ).toBeInTheDocument();

    await clickChip('menu Deutsch');
    await screen.findByText('· Deutsch');

    expect(mockTranslateDraft).toHaveBeenLastCalledWith({
      text: SOURCE_TEXT,
      subject: null,
      to: 'de',
    });
    await clickChip('Вернуть мой текст');
    expect(composer.body).toBe(FORMATTED_BODY);
  });

  it('should give back the very first own text after edits and further translations', async () => {
    mockTranslateDraft
      .mockResolvedValueOnce(translated({ subject: null }))
      .mockResolvedValueOnce(
        translated({ subject: null, to: 'ky', text: 'Кайрымдуу кеч' }),
      );
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('· English');
    const edited = serializePlainTextAsAdvancedTextEditorDocument(
      'Good afternoon, edited',
    );

    typeBody(edited);
    await clickChip('menu Кыргызча');

    expect(mockTranslateDraft).toHaveBeenLastCalledWith({
      text: 'Good afternoon, edited',
      subject: null,
      to: 'ky',
    });
    await screen.findByText('· Кыргызча');

    await clickChip('Вернуть мой текст');

    expect(composer.body).toBe(FORMATTED_BODY);
  });

  it('should leave a subject the person edited after the translation', async () => {
    mockTranslateDraft.mockResolvedValue(translated());
    renderNewMessage();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('Перевод');
    act(() => composer.setSubject('Мой заголовок'));

    await clickChip('Вернуть мой текст');

    expect(composer.body).toBe(FORMATTED_BODY);
    expect(composer.subject).toBe('Мой заголовок');
  });

  it.each([
    ['in a thread', 'Заказ', 'thread-1'],
    ['by «RE:» where no thread is known', 'RE: Заказ', undefined],
    ['by «Fwd:» where no thread is known', ' fwd : Заказ', undefined],
  ])('should keep the subject of a reply %s', async (_, subject, threadId) => {
    mockTranslateDraft.mockResolvedValue(translated({ subject: null }));
    renderThread({
      draftKey: threadId === undefined ? undefined : DRAFT_KEY,
      threadId,
      defaultSubject: subject,
    });
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('Перевод');

    expect(mockTranslateDraft).toHaveBeenCalledWith(
      expect.objectContaining({ subject: null }),
    );
    expect(composer.subject).toBe(subject);
  });

  it('should keep the restore offered after a failed, same or too long translation', async () => {
    mockTranslateDraft
      .mockResolvedValueOnce(translated({ subject: null }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(translated({ same: true, text: null, to: 'ky' }))
      .mockResolvedValueOnce(translated({ truncated: true }));
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('Перевод');

    await clickChip('menu Deutsch');
    expect(
      await screen.findByText('Нет связи с сервером — перевод не получился.'),
    ).toBeInTheDocument();
    expect(screen.getByText('· English')).toBeInTheDocument();

    await clickChip('menu Кыргызча');
    expect(
      await screen.findByText('Текст уже на этом языке (Кыргызча).'),
    ).toBeInTheDocument();

    await clickChip('menu Deutsch');
    expect(
      await screen.findByText('Текст длинный — переведено начало.'),
    ).toBeInTheDocument();
    expect(composer.body).toBe(TRANSLATED_BODY);
    expect(
      screen.getByRole('button', { name: 'Вернуть мой текст' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['an empty translation', translated({ text: '  ', subject: null })],
    ['no text and no subject', translated({ text: null, subject: null })],
  ])('should take %s as a failure and leave the body', async (_, answer) => {
    mockTranslateDraft.mockResolvedValue(answer);
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');

    expect(
      await screen.findByText('Не удалось перевести.'),
    ).toBeInTheDocument();
    expect(composer.body).toBe(FORMATTED_BODY);
  });

  it('should translate only the subject of a new message whose text is already in the language', async () => {
    mockTranslateDraft.mockResolvedValue(translated({ text: null }));
    renderNewMessage();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('Перевод');

    expect(composer.body).toBe(FORMATTED_BODY);
    expect(composer.subject).toBe('Offer');
  });

  it('should not put in an answer for a text that changed meanwhile', async () => {
    const answer = deferred();

    mockTranslateDraft.mockReturnValue(answer.promise);
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    const edited = serializePlainTextAsAdvancedTextEditorDocument('More text');

    typeBody(edited);
    await act(async () => answer.resolve(translated()));

    expect(
      await screen.findByText(
        'Текст изменился, пока шёл перевод — нажмите ещё раз.',
      ),
    ).toBeInTheDocument();
    expect(composer.body).toBe(edited);
  });

  it('should send no more than the mutation takes and leave a cut text alone', async () => {
    mockTranslateDraft.mockResolvedValue(translated({ truncated: true }));
    renderNewMessage('Тема '.repeat(500));
    const longBody = serializePlainTextAsAdvancedTextEditorDocument(
      'слово '.repeat(40_000),
    );

    typeBody(longBody);
    await clickChip('→ English');

    const [{ text, subject }] = mockTranslateDraft.mock.calls[0];

    expect(text).toHaveLength(200_000);
    expect(subject).toHaveLength(2000);
    expect(
      await screen.findByText('Текст длинный — переведено начало.'),
    ).toBeInTheDocument();
    expect(composer.body).toBe(longBody);
  });

  it('should keep a subject edited while the translation was on its way', async () => {
    const answer = deferred();

    mockTranslateDraft.mockReturnValue(answer.promise);
    renderNewMessage();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    act(() => composer.setSubject('Моя новая тема'));
    await act(async () => answer.resolve(translated()));

    await screen.findByText('Перевод');
    expect(composer.body).toBe(TRANSLATED_BODY);
    expect(composer.subject).toBe('Моя новая тема');

    await clickChip('Вернуть мой текст');

    expect(composer.body).toBe(FORMATTED_BODY);
    expect(composer.subject).toBe('Моя новая тема');
  });

  it.each(['send', 'cancel'])(
    'should not bring back a reply closed by «%s» while its translation was on its way',
    async (closingButton) => {
      const answer = deferred();

      mockTranslateDraft.mockReturnValue(answer.promise);
      renderReply();
      typeBody(FORMATTED_BODY);

      await clickChip('→ English');
      await clickChip(closingButton);
      await act(async () => answer.resolve(translated()));

      expect(store.get(draftAtom())).toBeNull();
      expect(JSON.stringify(sessionStorage)).not.toContain('Добрый день');
    },
  );

  it('should keep the own text with the reply draft, and drop it with the draft', async () => {
    mockTranslateDraft.mockResolvedValue(translated({ subject: null }));
    renderReply();
    typeBody(FORMATTED_BODY);

    await clickChip('→ English');
    await screen.findByText('Перевод');

    expect(store.get(draftAtom())?.wschatMailOriginal?.body).toBe(
      FORMATTED_BODY,
    );

    await clickChip('send');
    await screen.findByRole('button', { name: 'reply' });

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockSendEmail.mock.calls[0][0])).not.toContain(
      'Добрый день',
    );
    expect(store.get(draftAtom())).toBeNull();

    await clickChip('reply');
    typeBody(serializePlainTextAsAdvancedTextEditorDocument('Новый ответ'));

    expect(screen.queryByText('Перевод')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Вернуть мой текст' }),
    ).not.toBeInTheDocument();
  });

  it('should still offer the own text when the reply is opened again', async () => {
    mockTranslateDraft.mockResolvedValue(translated({ subject: null }));
    const first = renderReply();

    typeBody(FORMATTED_BODY);
    await clickChip('→ English');
    await screen.findByText('Перевод');
    first.unmount();

    renderReply();

    expect(composer.body).toBe(TRANSLATED_BODY);
    await clickChip('Вернуть мой текст');
    expect(composer.body).toBe(FORMATTED_BODY);
  });

  it('should keep the own text of a server draft while the text is wiped', async () => {
    mockTranslateDraft.mockResolvedValue(translated({ subject: null }));
    renderThread({
      threadId: 'thread-1',
      defaultSubject: 'Re: Заказ',
      draftPrefill: {
        messageId: 'draft-1',
        to: 'ada@example.com',
        cc: '',
        bcc: '',
        subject: 'Re: Заказ',
        body: FORMATTED_BODY,
      },
    });

    await clickChip('→ English');
    await screen.findByText('Перевод');
    typeBody(serializePlainTextAsAdvancedTextEditorDocument(''));

    await clickChip('Вернуть мой текст');

    expect(composer.body).toBe(FORMATTED_BODY);
    expect(JSON.stringify(sessionStorage)).not.toContain('Добрый день');
  });

  it('should not translate a text holding an insert it would lose', async () => {
    const withVariable = JSON.stringify({
      type: 'doc',
      attrs: { schemaVersion: 1 },
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Здравствуйте, ' },
            { type: 'variableTag', attrs: { variable: '{{name}}' } },
          ],
        },
      ],
    });

    renderNewMessage('');
    typeBody(withVariable);

    await clickChip('→ English');

    expect(
      screen.getByText(
        'В тексте есть вставки, которые перевод не сохранит. Уберите их или переведите текст до вставки.',
      ),
    ).toBeInTheDocument();
    expect(mockTranslateDraft).not.toHaveBeenCalled();
    expect(composer.body).toBe(withVariable);
  });

  it('should have no language menu without a list of languages', () => {
    mockTranslator.current = { ...DEFAULT_TRANSLATOR, languages: [] };
    renderNewMessage('');
    typeBody(FORMATTED_BODY);

    expect(screen.getByRole('button', { name: '→ en' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Другой язык' }),
    ).not.toBeInTheDocument();
  });

  it('should show nothing while the translator is off', () => {
    mockTranslator.current = { ...DEFAULT_TRANSLATOR, enabled: false };
    renderNewMessage('');

    expect(screen.queryByRole('button', { name: /^→ / })).toBeNull();
  });
});
