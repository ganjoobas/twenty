import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'twenty-ui/primitives/typography';

const StyledHint = styled.div`
  align-self: stretch;
  text-align: center;
`;

export const WschatAiChatSpendingHint = () => {
  const { t } = useLingui();

  return (
    <StyledHint>
      <Text size="sm" color="tertiary">
        {t({
          message:
            "AI answers are paid from your company's AI balance. Spending — in WSChat: AI → Balance and spending.",
          context: 'wschat.ai',
        })}
      </Text>
    </StyledHint>
  );
};
