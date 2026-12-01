import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode } from 'react';

import { WschatMailDeleteDialog } from '@/wschat/components/WschatMailDeleteDialog';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const mockCloseDialog = jest.fn();
const mockDeleteThreads = jest.fn();
const mockTrash = { canDeleteInMailbox: false, retentionDays: 14 };

jest.mock('@/ui/layout/dialog/hooks/useDialog', () => ({
  useDialog: () => ({ closeDialog: mockCloseDialog }),
}));

jest.mock('@/wschat/hooks/useWschatMailTrash', () => ({
  useWschatMailTrash: () => mockTrash,
}));

jest.mock('@/wschat/hooks/useWschatMailThreadChanges', () => ({
  useWschatMailThreadChanges: () => ({ deleteThreads: mockDeleteThreads }),
}));

// The app's dialog shell, reduced to what matters here: a dismissal (Escape, a click outside) goes
// through onClose only while the dialog is dismissible
jest.mock('@/ui/layout/dialog/components/DialogInstance', () => ({
  DialogInstance: ({
    children,
    dismissible,
    onClose,
  }: {
    children: (props: { onKeyDown: () => void }) => ReactNode;
    dismissible: boolean;
    onClose: () => void;
  }) => (
    <div>
      {children({ onKeyDown: () => undefined })}
      <button
        type="button"
        onClick={() => {
          if (dismissible) {
            onClose();
          }
        }}
      >
        dismiss
      </button>
    </div>
  ),
}));

jest.mock('twenty-ui/primitives/surfaces', () => {
  const Part = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );

  return {
    Dialog: {
      Popup: Part,
      Header: Part,
      Title: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
      Description: Part,
      Footer: Part,
    },
  };
});

const renderDialog = (onFinished = jest.fn()) =>
  render(
    <I18nProvider i18n={i18n}>
      <WschatMailDeleteDialog
        dialogId="dialog"
        messageThreadIds={['thread-1']}
        onFinished={onFinished}
      />
    </I18nProvider>,
  );

describe('WschatMailDeleteDialog in Russian', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockTrash.canDeleteInMailbox = false;
  });

  it('should offer only the CRM while the mailbox variant is not available', () => {
    renderDialog();

    expect(
      screen.getByRole('heading', { name: 'Удалить переписку?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Переписка попадёт в корзину, оттуда её можно вернуть. Срок хранения в корзине — 14 дней.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Только в CRM' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отмена' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'И в почтовом ящике' }),
    ).not.toBeInTheDocument();
  });

  it('should block every button and every dismissal until the answer, then finish once', async () => {
    mockTrash.canDeleteInMailbox = true;
    let answer: (isDeleted: boolean) => void = () => undefined;

    mockDeleteThreads.mockReturnValue(
      new Promise<boolean>((resolve) => {
        answer = resolve;
      }),
    );
    const onFinished = jest.fn();

    renderDialog(onFinished);

    expect(
      screen.getByText(/В почтовом ящике письмо тоже попадёт в его корзину\./),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'И в почтовом ящике' }),
    );

    expect(mockDeleteThreads).toHaveBeenCalledWith(['thread-1'], true);
    for (const name of ['И в почтовом ящике', 'Отмена', 'Только в CRM']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }

    await userEvent.click(screen.getByRole('button', { name: 'dismiss' }));
    expect(onFinished).not.toHaveBeenCalled();

    answer(true);

    await waitFor(() => expect(onFinished).toHaveBeenCalledWith(true));
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(mockCloseDialog).toHaveBeenCalledWith('dialog');
  });

  it('should delete only in the CRM from the main button', async () => {
    mockDeleteThreads.mockResolvedValue(true);
    const onFinished = jest.fn();

    renderDialog(onFinished);

    await userEvent.click(screen.getByRole('button', { name: 'Только в CRM' }));

    expect(mockDeleteThreads).toHaveBeenCalledWith(['thread-1'], false);
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
  });

  it('should finish once on a dismissal before anything is sent', async () => {
    const onFinished = jest.fn();

    renderDialog(onFinished);

    await userEvent.click(screen.getByRole('button', { name: 'dismiss' }));

    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledWith(false);
    expect(mockDeleteThreads).not.toHaveBeenCalled();
  });
});
