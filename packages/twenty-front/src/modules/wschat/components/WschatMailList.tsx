import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { isDefined } from 'twenty-shared/utils';
import { IconRefresh } from 'twenty-ui/icon';
import { Button } from 'twenty-ui/primitives/input';
import { themeCssVariables } from 'twenty-ui/theme';

import { ActivityList } from '@/activities/components/ActivityList';
import { CustomResolverFetchMoreLoader } from '@/activities/components/CustomResolverFetchMoreLoader';
import { SkeletonLoader } from '@/activities/components/SkeletonLoader';
import { EmailThreadPreview } from '@/activities/emails/components/EmailThreadPreview';
import { AnimatedPlaceholder } from '@/ui/feedback/empty-state/components/AnimatedPlaceholder/AnimatedPlaceholder';
import { ErrorState } from '@/ui/feedback/empty-state/components/ErrorState';
import { WschatMailEmptyState } from '@/wschat/components/WschatMailEmptyState';
import { useWschatMailboxStatus } from '@/wschat/hooks/useWschatMailboxStatus';
import { useWschatMyTimelineThreads } from '@/wschat/hooks/useWschatMyTimelineThreads';
import { type WschatMailBox } from '@/wschat/types/WschatMyTimelineThread';
import { toWschatTimelineThread } from '@/wschat/utils/toWschatTimelineThread';

const StyledContainer = styled.div`
  box-sizing: border-box;
  display: flex;
  flex: 1;
  min-height: 0;
  padding: ${themeCssVariables.spacing[4]};
`;

type WschatMailListProps = {
  box: WschatMailBox;
};

export const WschatMailList = ({ box }: WschatMailListProps) => {
  const { t } = useLingui();
  const {
    threads,
    firstQueryLoading,
    isFetchingMore,
    fetchMoreThreads,
    error,
    refetch,
  } = useWschatMyTimelineThreads(box);
  const { status, loading: statusLoading } = useWschatMailboxStatus();

  if (firstQueryLoading || (threads.length === 0 && statusLoading)) {
    return <SkeletonLoader />;
  }

  if (isDefined(error) && threads.length === 0) {
    return (
      <ErrorState.Root>
        <AnimatedPlaceholder type="errorIndex" />
        <ErrorState.Content>
          <ErrorState.Title>{t`We couldn't load your mail`}</ErrorState.Title>
        </ErrorState.Content>
        <Button
          startIcon={<IconRefresh />}
          onClick={() => refetch()}
          variant="outline"
        >{t`Try again`}</Button>
      </ErrorState.Root>
    );
  }

  if (threads.length === 0) {
    return <WschatMailEmptyState status={status} />;
  }

  return (
    <StyledContainer>
      <ActivityList isScrollable>
        {threads.map((thread) => (
          <EmailThreadPreview
            key={thread.id}
            thread={toWschatTimelineThread(thread)}
            divider
          />
        ))}
        <CustomResolverFetchMoreLoader
          loading={isFetchingMore}
          onLastRowVisible={fetchMoreThreads}
        />
      </ActivityList>
    </StyledContainer>
  );
};
