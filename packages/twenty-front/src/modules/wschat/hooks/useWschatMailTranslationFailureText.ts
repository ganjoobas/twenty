import { useLingui } from '@lingui/react/macro';

import { type WschatMailTranslationFailure } from '@/wschat/utils/getWschatMailTranslationFailure';

export const useWschatMailTranslationFailureText = () => {
  const { t } = useLingui();

  return (failure: WschatMailTranslationFailure): string => {
    switch (failure.kind) {
      case 'refused':
        return failure.message;
      case 'offline':
        return t({
          message: 'No connection to the server, the translation failed.',
          context: 'wschat.mail',
        });
      case 'failed':
        return t({ message: 'Could not translate.', context: 'wschat.mail' });
    }
  };
};
