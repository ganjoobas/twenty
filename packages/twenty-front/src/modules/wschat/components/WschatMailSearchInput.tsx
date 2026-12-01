import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { IconSearch } from 'twenty-ui/icon';
import { Input, InputGroup } from 'twenty-ui/primitives/input';
import { useTheme } from 'twenty-ui/theme';

const StyledSearch = styled.div`
  max-width: 280px;
  min-width: 0;
  width: 100%;
`;

type WschatMailSearchInputProps = {
  value: string;
  onChange: (value: string) => void;
};

export const WschatMailSearchInput = ({
  value,
  onChange,
}: WschatMailSearchInputProps) => {
  const { t } = useLingui();
  const theme = useTheme();
  const placeholder = t`Find a message: subject, name, address`;

  return (
    <StyledSearch>
      <InputGroup
        size="sm"
        startElement={<IconSearch size={theme.icon.size.sm} />}
      >
        <Input
          type="search"
          role="searchbox"
          size="sm"
          aria-label={placeholder}
          placeholder={placeholder}
          value={value}
          onValueChange={(nextValue) => onChange(String(nextValue))}
        />
      </InputGroup>
    </StyledSearch>
  );
};
