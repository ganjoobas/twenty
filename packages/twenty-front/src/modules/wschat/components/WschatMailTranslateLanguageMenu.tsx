import { useLingui } from '@lingui/react/macro';
import { type ReactNode } from 'react';
import { ListItemButton } from 'twenty-ui/components/navigation';

import { Dropdown } from '@/ui/layout/dropdown/components/Dropdown';
import { DropdownMenuHeader } from '@/ui/layout/dropdown/components/DropdownMenuHeader/DropdownMenuHeader';
import { DropdownMenuItemsContainer } from '@/ui/layout/dropdown/components/DropdownMenuItemsContainer';
import { LegacyDropdownContent } from '@/ui/layout/dropdown/components/LegacyDropdownContent';
import { GenericDropdownContentWidth } from '@/ui/layout/dropdown/constants/GenericDropdownContentWidth';
import { useCloseDropdown } from '@/ui/layout/dropdown/hooks/useCloseDropdown';
import { type WschatMailTranslatorLanguage } from '@/wschat/types/WschatMailTranslator';

type WschatMailTranslateLanguageMenuProps = {
  dropdownId: string;
  clickableComponent: ReactNode;
  languages: WschatMailTranslatorLanguage[];
  selectedCode?: string | null;
  disabled?: boolean;
  onSelect: (code: string) => void;
};

// «Другой язык»: the whole catalogue WSChat translates into
export const WschatMailTranslateLanguageMenu = ({
  dropdownId,
  clickableComponent,
  languages,
  selectedCode,
  disabled = false,
  onSelect,
}: WschatMailTranslateLanguageMenuProps) => {
  const { t } = useLingui();
  const { closeDropdown } = useCloseDropdown();

  return (
    <Dropdown
      dropdownId={dropdownId}
      dropdownPlacement="bottom-start"
      disableClickForClickableComponent={disabled}
      clickableComponent={clickableComponent}
      dropdownComponents={
        <LegacyDropdownContent
          widthInPixels={GenericDropdownContentWidth.Medium}
        >
          <DropdownMenuHeader>
            {t({ message: 'Other language', context: 'wschat.mail' })}
          </DropdownMenuHeader>
          <DropdownMenuItemsContainer hasMaxHeight>
            {languages.map((language) => (
              <ListItemButton
                key={language.code}
                role="option"
                aria-selected={language.code === selectedCode}
                selected={language.code === selectedCode}
                indicator="check"
                onClick={() => {
                  closeDropdown(dropdownId);
                  onSelect(language.code);
                }}
              >
                {language.name}
              </ListItemButton>
            ))}
          </DropdownMenuItemsContainer>
        </LegacyDropdownContent>
      }
    />
  );
};
