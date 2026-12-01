import { useQuery } from '@apollo/client/react';

import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { GET_MY_MAIL_TRANSLATOR } from '@/wschat/graphql/myMailTranslator';
import {
  type WschatMailTranslator,
  type WschatMyMailTranslatorQueryResult,
} from '@/wschat/types/WschatMailTranslator';

const TRANSLATOR_OFF: WschatMailTranslator = {
  enabled: false,
  reason: null,
  viewerLanguage: null,
  suggestedLanguages: [],
  languages: [],
};

// One request per page load, shared by every message and composer; no answer means no translator
export const useWschatMailTranslator = () => {
  const apolloCoreClient = useApolloCoreClient();
  const { data } = useQuery<WschatMyMailTranslatorQueryResult>(
    GET_MY_MAIL_TRANSLATOR,
    { client: apolloCoreClient, fetchPolicy: 'cache-first' },
  );

  const translator = data?.getMyMailTranslator ?? TRANSLATOR_OFF;

  const getLanguageName = (code: string) =>
    translator.languages.find((language) => language.code === code)?.name ??
    code;

  return { translator, getLanguageName };
};
