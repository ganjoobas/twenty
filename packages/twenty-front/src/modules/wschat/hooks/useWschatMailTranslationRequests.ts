import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import {
  TRANSLATE_MY_MAIL_DRAFT,
  TRANSLATE_MY_MAIL_MESSAGE,
} from '@/wschat/graphql/myMailTranslator';
import {
  type WschatMailTranslation,
  type WschatTranslateMyMailDraftMutationResult,
  type WschatTranslateMyMailMessageMutationResult,
} from '@/wschat/types/WschatMailTranslator';

export const useWschatMailTranslationRequests = () => {
  const apolloCoreClient = useApolloCoreClient();

  // null: not one of the viewer's own messages, or onlyStored with nothing stored
  const translateMessage = async (variables: {
    messageId: string;
    to: string;
    onlyStored: boolean;
  }): Promise<WschatMailTranslation | null> => {
    const { data } =
      await apolloCoreClient.mutate<WschatTranslateMyMailMessageMutationResult>(
        { mutation: TRANSLATE_MY_MAIL_MESSAGE, variables },
      );

    return data?.translateMyMailMessage ?? null;
  };

  const translateDraft = async (variables: {
    text: string;
    subject: string | null;
    to: string;
  }): Promise<WschatMailTranslation | null> => {
    const { data } =
      await apolloCoreClient.mutate<WschatTranslateMyMailDraftMutationResult>({
        mutation: TRANSLATE_MY_MAIL_DRAFT,
        variables,
      });

    return data?.translateMyMailDraft ?? null;
  };

  return { translateMessage, translateDraft };
};
