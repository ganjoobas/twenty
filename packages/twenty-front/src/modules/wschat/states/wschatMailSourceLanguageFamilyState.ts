import { createAtomFamilyState } from '@/ui/utilities/state/jotai/utils/createAtomFamilyState';

// Per thread id: the language of its last message translated in this tab, offered first when replying
export const wschatMailSourceLanguageFamilyState = createAtomFamilyState<
  string | null,
  string
>({
  key: 'wschat/mailSourceLanguageFamilyState',
  defaultValue: null,
});
