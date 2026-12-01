import { createAtomFamilyState } from '@/ui/utilities/state/jotai/utils/createAtomFamilyState';
import { type WschatMailTranslation } from '@/wschat/types/WschatMailTranslator';

export type WschatMailMessageTranslationState = {
  translation: WschatMailTranslation | null;
  // The person's request is running: kept with the message so collapsing it cannot send another
  isPending: boolean;
  // The stored translation was asked for once in this tab
  hasAskedForStored: boolean;
};

// Per message id, for this tab: a translation stays when the message is collapsed and opened again
export const wschatMailTranslationFamilyState = createAtomFamilyState<
  WschatMailMessageTranslationState,
  string
>({
  key: 'wschat/mailTranslationFamilyState',
  defaultValue: {
    translation: null,
    isPending: false,
    hasAskedForStored: false,
  },
});
