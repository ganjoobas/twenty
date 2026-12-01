import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';

import { WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME } from '@/wschat/constants/WschatMailChangedBrowserEventName';
import { useWschatMailThreadChanges } from '@/wschat/hooks/useWschatMailThreadChanges';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const mockMutate = jest.fn();
const mockEnqueueToast = jest.fn();

jest.mock('@/object-metadata/hooks/useApolloCoreClient', () => ({
  useApolloCoreClient: () => ({ mutate: mockMutate }),
}));

jest.mock('twenty-ui/components/feedback', () => ({
  useToast: () => ({ enqueueToast: mockEnqueueToast }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider i18n={i18n}>{children}</I18nProvider>
);

describe('useWschatMailThreadChanges', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  beforeEach(() => jest.clearAllMocks());

  it('should tell the list to reload after a delete and say what happened', async () => {
    const listener = jest.fn();

    window.addEventListener(WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME, listener);
    mockMutate.mockResolvedValue({
      data: {
        deleteMyMailThreads: [
          { messageThreadId: 'thread-1', outcome: 'DONE', reason: null },
        ],
      },
    });
    const { result } = renderHook(() => useWschatMailThreadChanges(), {
      wrapper,
    });

    let isDeleted = false;

    await act(async () => {
      isDeleted = await result.current.deleteThreads(['thread-1'], true);
    });

    expect(isDeleted).toBe(true);
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: { messageThreadIds: ['thread-1'], alsoInMailbox: true },
      }),
    );
    expect(mockEnqueueToast).toHaveBeenCalledWith({
      status: 'success',
      children: 'Перенесено в корзину',
    });
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(
      WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME,
      listener,
    );
  });

  it('should give the reason of a failed restore', async () => {
    mockMutate.mockResolvedValue({
      data: {
        restoreMyMailThreads: [
          {
            messageThreadId: 'thread-1',
            outcome: 'FAILED',
            reason: 'MAILBOX_UNREACHABLE',
          },
        ],
      },
    });
    const { result } = renderHook(() => useWschatMailThreadChanges(), {
      wrapper,
    });

    let isRestored = true;

    await act(async () => {
      isRestored = await result.current.restoreThreads(['thread-1']);
    });

    expect(isRestored).toBe(false);
    expect(mockEnqueueToast).toHaveBeenCalledWith({
      status: 'error',
      children: 'Не всё удалось восстановить',
      description:
        'Не удалось подключиться к почтовому ящику. Попробуйте позже.',
    });
  });

  it.each([
    [
      'restore',
      'CRM_ONLY',
      'warning',
      'Восстановлено только в CRM: верните письмо из корзины в самой почте.',
    ],
    [
      'delete',
      'FAILED',
      'error',
      'Этот ящик отсюда изменить нельзя. Переписку можно удалить только в CRM.',
    ],
    [
      'delete',
      'CRM_ONLY',
      'warning',
      'Удалено только в CRM: этот ящик отсюда не изменить.',
    ],
  ] as const)(
    'should word an unsupported mailbox for %s (%s)',
    async (kind, outcome, status, text) => {
      const change = {
        messageThreadId: 'thread-1',
        outcome,
        reason: 'MAILBOX_NOT_SUPPORTED',
      };

      mockMutate.mockResolvedValue({
        data:
          kind === 'delete'
            ? { deleteMyMailThreads: [change] }
            : { restoreMyMailThreads: [change] },
      });
      const { result } = renderHook(() => useWschatMailThreadChanges(), {
        wrapper,
      });

      await act(async () => {
        await (kind === 'delete'
          ? result.current.deleteThreads(['thread-1'], true)
          : result.current.restoreThreads(['thread-1']));
      });

      const toast = mockEnqueueToast.mock.calls[0][0];

      expect(toast.status).toBe(status);
      expect(outcome === 'FAILED' ? toast.description : toast.children).toBe(
        text,
      );
    },
  );
});
