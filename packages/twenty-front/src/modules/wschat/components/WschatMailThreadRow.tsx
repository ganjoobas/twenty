import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { IconRestore, IconTrash } from 'twenty-ui/icon';
import { LightIconButton } from 'twenty-ui/components/input';
import { themeCssVariables } from 'twenty-ui/theme';

import { EmailThreadPreview } from '@/activities/emails/components/EmailThreadPreview';
import { type TimelineThread } from '~/generated/graphql';

// The row and its action share one background and divider, so the action reads as part of the row
const StyledRow = styled.div`
  align-items: center;
  background-color: ${themeCssVariables.background.secondary};
  border-bottom: 1px solid ${themeCssVariables.border.color.medium};
  display: flex;
  padding-right: ${themeCssVariables.spacing[2]};

  > :first-child {
    flex: 1;
    min-width: 0;
  }
`;

type WschatMailThreadRowProps = {
  thread: TimelineThread;
  isInTrash: boolean;
  isDisabled: boolean;
  onDelete: (messageThreadId: string) => void;
  onRestore: (messageThreadId: string) => void;
};

export const WschatMailThreadRow = ({
  thread,
  isInTrash,
  isDisabled,
  onDelete,
  onRestore,
}: WschatMailThreadRowProps) => {
  const { t } = useLingui();
  const actionTitle = isInTrash
    ? t({ message: 'Restore', context: 'wschat.mail' })
    : t({ message: 'Delete', context: 'wschat.mail' });

  return (
    <StyledRow>
      <EmailThreadPreview thread={thread} />
      <LightIconButton
        aria-label={actionTitle}
        tooltip={actionTitle}
        disabled={isDisabled}
        onClick={() => (isInTrash ? onRestore(thread.id) : onDelete(thread.id))}
      >
        {isInTrash ? <IconRestore /> : <IconTrash />}
      </LightIconButton>
    </StyledRow>
  );
};
