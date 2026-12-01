import { useQuery } from '@apollo/client/react';

import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { GET_MY_MAIL_TRASH } from '@/wschat/graphql/myMailTrash';
import { type WschatMyMailTrashQueryResult } from '@/wschat/types/WschatMailTrash';

// The workspace default until the server answers
const DEFAULT_TRASH_RETENTION_DAYS = 14;

export const useWschatMailTrash = () => {
  const apolloCoreClient = useApolloCoreClient();
  const { data } = useQuery<WschatMyMailTrashQueryResult>(GET_MY_MAIL_TRASH, {
    client: apolloCoreClient,
    fetchPolicy: 'cache-and-network',
  });

  return {
    canDeleteInMailbox: data?.getMyMailTrash.canDeleteInMailbox ?? false,
    retentionDays:
      data?.getMyMailTrash.retentionDays ?? DEFAULT_TRASH_RETENTION_DAYS,
  };
};
