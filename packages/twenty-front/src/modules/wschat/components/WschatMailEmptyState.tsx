import { useLingui } from '@lingui/react/macro';
import { SettingsPath } from 'twenty-shared/types';
import { Button } from 'twenty-ui/primitives/input';

import { AnimatedPlaceholder } from '@/ui/feedback/empty-state/components/AnimatedPlaceholder/AnimatedPlaceholder';
import { EmptyState } from '@/ui/feedback/empty-state/components/EmptyState';
import { type WschatMailboxStatus } from '@/wschat/utils/getWschatMailboxStatus';
import { useNavigateSettings } from '~/hooks/useNavigateSettings';

type WschatMailEmptyStateProps = {
  status: WschatMailboxStatus;
};

export const WschatMailEmptyState = ({ status }: WschatMailEmptyStateProps) => {
  const { t } = useLingui();
  const navigateSettings = useNavigateSettings();

  if (status.kind === 'noMailbox') {
    return (
      <EmptyState.Root>
        <AnimatedPlaceholder type="emptyInbox" />
        <EmptyState.Content>
          <EmptyState.Title>{t`Connect a mailbox`}</EmptyState.Title>
          <EmptyState.Description>
            {t`Your incoming and sent mail will show up here.`}
          </EmptyState.Description>
        </EmptyState.Content>
        <EmptyState.Actions>
          <Button
            variant="outline"
            onClick={() => navigateSettings(SettingsPath.AppPreferences)}
          >{t`Connect mailbox`}</Button>
        </EmptyState.Actions>
      </EmptyState.Root>
    );
  }

  if (status.kind === 'pendingConfiguration') {
    return (
      <EmptyState.Root>
        <AnimatedPlaceholder type="loadingAccounts" />
        <EmptyState.Content>
          <EmptyState.Title>{t`Finish setting up your mailbox`}</EmptyState.Title>
          <EmptyState.Description>
            {t`Choose what to import, and mail will start coming in.`}
          </EmptyState.Description>
        </EmptyState.Content>
        <EmptyState.Actions>
          <Button
            variant="outline"
            onClick={() =>
              navigateSettings(
                SettingsPath.AppPreferencesAccountConfiguration,
                {
                  connectedAccountId: status.connectedAccountId,
                },
              )
            }
          >{t`Finish setup`}</Button>
        </EmptyState.Actions>
      </EmptyState.Root>
    );
  }

  if (status.kind === 'importing') {
    return (
      <EmptyState.Root>
        <AnimatedPlaceholder type="loadingMessages" />
        <EmptyState.Content>
          <EmptyState.Title>{t`Mail is loading…`}</EmptyState.Title>
          <EmptyState.Description>
            {t`Messages will show up here as soon as they are imported.`}
          </EmptyState.Description>
        </EmptyState.Content>
      </EmptyState.Root>
    );
  }

  return (
    <EmptyState.Root>
      <AnimatedPlaceholder type="emptyInbox" />
      <EmptyState.Content>
        <EmptyState.Title>{t`No mail yet`}</EmptyState.Title>
      </EmptyState.Content>
    </EmptyState.Root>
  );
};
