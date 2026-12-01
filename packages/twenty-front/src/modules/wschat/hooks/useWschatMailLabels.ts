import { useQuery } from '@apollo/client/react';

import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { GET_MY_MAIL_LABELS } from '@/wschat/graphql/getMyMailLabels';
import { type WschatMyMailLabelsQueryResult } from '@/wschat/types/WschatMyTimelineThread';

export const useWschatMailLabels = () => {
  const apolloCoreClient = useApolloCoreClient();
  const { data, loading } = useQuery<WschatMyMailLabelsQueryResult>(
    GET_MY_MAIL_LABELS,
    {
      client: apolloCoreClient,
      fetchPolicy: 'cache-and-network',
    },
  );

  return {
    categories: data?.getMyMailLabels.categories ?? [],
    folderNames: data?.getMyMailLabels.folderNames ?? [],
    // A failed request leaves the page unsorted rather than waiting
    isFirstLoad: loading && data === undefined,
  };
};
