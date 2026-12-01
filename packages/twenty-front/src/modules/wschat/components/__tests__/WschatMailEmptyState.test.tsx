import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { WschatMailEmptyState } from '@/wschat/components/WschatMailEmptyState';
import { type WschatMailboxStatus } from '@/wschat/utils/getWschatMailboxStatus';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const CurrentPath = () => (
  <div data-testid="path">{useLocation().pathname}</div>
);

const renderEmptyState = (status: WschatMailboxStatus) =>
  render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/mail']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <WschatMailEmptyState status={status} />
                <CurrentPath />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </I18nProvider>,
  );

describe('WschatMailEmptyState in Russian', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  it('should lead to the accounts settings when no mailbox is connected', async () => {
    renderEmptyState({ kind: 'noMailbox' });

    expect(screen.getByText('Подключите почтовый ящик')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Подключить ящик' }),
    );

    expect(screen.getByTestId('path')).toHaveTextContent(
      '/settings/app-preferences',
    );
  });

  it('should lead to the configuration step of the waiting mailbox', async () => {
    renderEmptyState({
      kind: 'pendingConfiguration',
      connectedAccountId: 'account-1',
    });

    expect(screen.getByText('Завершите настройку ящика')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Завершить настройку' }),
    );

    expect(screen.getByTestId('path')).toHaveTextContent(
      '/settings/app-preferences/accounts/account-1/configuration',
    );
  });

  it('should say the first import is running', () => {
    renderEmptyState({ kind: 'importing' });

    expect(screen.getByText('Почта загружается…')).toBeInTheDocument();
  });

  it('should say there is no mail yet', () => {
    renderEmptyState({ kind: 'ready' });

    expect(screen.getByText('Писем пока нет')).toBeInTheDocument();
  });
});
