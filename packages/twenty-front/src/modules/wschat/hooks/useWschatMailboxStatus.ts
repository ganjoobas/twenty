import { useMyMessageChannels } from '@/settings/accounts/hooks/useMyMessageChannels';
import { getWschatMailboxStatus } from '@/wschat/utils/getWschatMailboxStatus';

export const useWschatMailboxStatus = () => {
  const { channels, loading, hasLoaded } = useMyMessageChannels();

  return {
    loading: loading && !hasLoaded,
    status: getWschatMailboxStatus(channels),
  };
};
