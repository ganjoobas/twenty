import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { isDefined } from 'twenty-shared/utils';
import { IconMail } from 'twenty-ui/icon';
import { Button } from 'twenty-ui/primitives/input';
import { themeCssVariables } from 'twenty-ui/theme';

import { useFirstConnectedAccount } from '@/activities/emails/hooks/useFirstConnectedAccount';
import { useOpenComposeEmailInSidePanel } from '@/side-panel/hooks/useOpenComposeEmailInSidePanel';

const StyledContainer = styled.div`
  align-items: center;
  display: flex;
  gap: ${themeCssVariables.spacing[2]};
  justify-content: flex-end;
  min-width: 0;
`;

const StyledHint = styled.span`
  color: ${themeCssVariables.font.color.tertiary};
  font-size: ${themeCssVariables.font.size.sm};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// The upstream composer with the viewer's first account able to send (an IMAP account needs SMTP for that)
export const WschatMailComposeButton = () => {
  const { t } = useLingui();
  const { connectedAccountId, loading } = useFirstConnectedAccount();
  const { openComposeEmailInSidePanel } = useOpenComposeEmailInSidePanel();
  const canSend = isDefined(connectedAccountId);

  return (
    <StyledContainer>
      {!loading && !canSend && (
        <StyledHint>{t`To write, connect a mailbox that can send (SMTP)`}</StyledHint>
      )}
      <Button
        size="sm"
        startIcon={<IconMail />}
        disabled={!canSend}
        onClick={() => {
          if (isDefined(connectedAccountId)) {
            openComposeEmailInSidePanel({ connectedAccountId });
          }
        }}
      >
        {t({ message: 'Write', context: 'wschat.mail' })}
      </Button>
    </StyledContainer>
  );
};
