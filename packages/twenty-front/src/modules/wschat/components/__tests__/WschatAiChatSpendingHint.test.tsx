import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, screen } from '@testing-library/react';
import { Document } from '@tiptap/extension-document';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Text } from '@tiptap/extension-text';
import { Editor } from '@tiptap/react';
import { type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { type ExtendedUIMessage } from 'twenty-shared/ai';

import { AiChatEditorSection } from '@/ai-chat/composer/components/AiChatEditorSection';
import { aiChatThreadDisplayedMessagesFamilyState } from '@/ai-chat/states/display/aiChatThreadDisplayedMessagesFamilyState';
import { newAiChatThreadIdState } from '@/ai-chat/states/newAiChatThreadIdState';
import { AiChatTestInstance } from '@/ai-chat/testing/AiChatTestInstance';
import { messages as russianMessages } from '~/locales/generated/ru-RU';
import { getJestMetadataAndApolloMocksWrapper } from '~/testing/jest/getJestMetadataAndApolloMocksWrapper';
import { getTestEnrichedObjectMetadataItemsMock } from '~/testing/utils/getTestEnrichedObjectMetadataItemsMock';

const THREAD_ID = '20202020-7c1e-4a0f-9d2b-3f4e5a6b7c8d';
const HINT =
  'Ответы AI оплачиваются с AI-баланса компании. Расход — в WSChat: AI → Баланс и расход.';

const useAiChatEditor = jest.fn();
jest.mock('@/ai-chat/composer/hooks/useAiChatEditor', () => ({
  useAiChatEditor: () => useAiChatEditor(),
}));
jest.mock('@/ai-chat/composer/hooks/useSendAiChatComposerMessage', () => ({
  useSendAiChatComposerMessage: () => ({
    sendAiChatComposerMessage: jest.fn(),
  }),
}));
jest.mock('@/ai-chat/tool-calls/components/AiChatPendingAskGate', () => ({
  AiChatPendingAskGate: ({ children }: { children: ReactNode }) => children,
}));

const objectMetadataItems = getTestEnrichedObjectMetadataItemsMock();

const renderChat = (messages: ExtendedUIMessage[]) => {
  const MetadataAndApolloWrapper = getJestMetadataAndApolloMocksWrapper({
    objectMetadataItems,
    onInitializeJotaiStore: (store) => {
      store.set(newAiChatThreadIdState.atom, THREAD_ID);
      store.set(
        aiChatThreadDisplayedMessagesFamilyState.atomFamily({
          threadId: THREAD_ID,
        }),
        messages,
      );
    },
  });

  return render(
    <MetadataAndApolloWrapper>
      <I18nProvider i18n={i18n}>
        <AiChatTestInstance threadId={THREAD_ID}>
          <MemoryRouter>
            <AiChatEditorSection />
          </MemoryRouter>
        </AiChatTestInstance>
      </I18nProvider>
    </MetadataAndApolloWrapper>,
  );
};

describe('AI spending hint under the AI chat composer', () => {
  let editor: Editor;

  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  beforeEach(() => {
    editor = new Editor({ extensions: [Document, Paragraph, Text] });
    useAiChatEditor.mockReturnValue({ editor });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('tells where AI spending is seen while the chat is empty', () => {
    renderChat([]);

    expect(screen.getByText(HINT)).toBeInTheDocument();
  });

  it('gives the room back to the conversation once it has a message', () => {
    renderChat([
      {
        id: 'message-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Сколько обращений за неделю?' }],
      },
    ]);

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
