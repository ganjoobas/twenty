import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, screen } from '@testing-library/react';

import { WschatMailList } from '@/wschat/components/WschatMailList';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

jest.mock('@/wschat/hooks/useWschatMyTimelineThreads', () => ({
  useWschatMyTimelineThreads: () => ({
    threads: [],
    refreshFirstPage: jest.fn(),
    firstQueryLoading: false,
    isFetchingMore: false,
    fetchMoreThreads: jest.fn(),
    error: undefined,
    refetch: jest.fn(),
  }),
}));

// Still loading the mailbox status: an empty inbox would wait for it, an empty trash does not
jest.mock('@/wschat/hooks/useWschatMailboxStatus', () => ({
  useWschatMailboxStatus: () => ({ status: undefined, loading: true }),
}));

jest.mock('@/wschat/hooks/useWschatMailTrash', () => ({
  useWschatMailTrash: () => ({ canDeleteInMailbox: false, retentionDays: 14 }),
}));

jest.mock('@/wschat/hooks/useWschatMailThreadChanges', () => ({
  useWschatMailThreadChanges: () => ({ restoreThreads: jest.fn() }),
}));

jest.mock('@/wschat/hooks/useWschatMailRefresh', () => ({
  useWschatMailRefresh: () => undefined,
}));

jest.mock('@/ui/layout/dialog/hooks/useDialog', () => ({
  useDialog: () => ({ openDialog: jest.fn() }),
}));

jest.mock(
  '@/ui/feedback/empty-state/components/AnimatedPlaceholder/AnimatedPlaceholder',
  () => ({ AnimatedPlaceholder: () => null }),
);

describe('WschatMailList, empty trash, in Russian', () => {
  beforeAll(() => {
    i18n.load('ru-RU', russianMessages);
    i18n.activate('ru-RU');
  });

  it('should say the trash is empty and how long it keeps mail', () => {
    render(
      <I18nProvider i18n={i18n}>
        <WschatMailList
          box="TRASH"
          label={null}
          search={null}
          isTyping={false}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('Корзина пуста')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Письма хранятся в корзине 14 дней, потом удаляются навсегда.',
      ),
    ).toBeInTheDocument();
  });
});
