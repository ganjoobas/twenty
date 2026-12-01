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
import { EmptyState } from '@/ui/feedback/empty-state/components/EmptyState';
import { ErrorState } from '@/ui/feedback/empty-state/components/ErrorState';
import { WschatMailEmptyState } from '@/wschat/components/WschatMailEmptyState';
import { useWschatMailboxStatus } from '@/wschat/hooks/useWschatMailboxStatus';
import { useWschatMailRefresh } from '@/wschat/hooks/useWschatMailRefresh';
import { useWschatMyTimelineThreads } from '@/wschat/hooks/useWschatMyTimelineThreads';
import {
  type WschatMailBox,
  type WschatMailLabel,
} from '@/wschat/types/WschatMyTimelineThread';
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
  label: WschatMailLabel | null;
  search: string | null;
  isTyping: boolean;
};

export const WschatMailList = ({
  box,
  label,
  search,
  isTyping,
}: WschatMailListProps) => {
  const { t } = useLingui();
  const {
    threads,
    refreshFirstPage,
    firstQueryLoading,
    isFetchingMore,
    fetchMoreThreads,
    error,
    refetch,
  } = useWschatMyTimelineThreads({ box, label, search });
  const rowTitles = {
    toSelfTitle: t({ message: 'To myself', context: 'wschat.mail' }),
    noSubjectTitle: t({ message: '(no subject)', context: 'wschat.mail' }),
  };
  const { status, loading: statusLoading } = useWschatMailboxStatus();

  useWschatMailRefresh({ refresh: refreshFirstPage, isPaused: isTyping });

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

  if (threads.length === 0 && isDefined(search)) {
    return (
      <EmptyState.Root>
        <AnimatedPlaceholder type="noMatchRecord" />
        <EmptyState.Content>
          <EmptyState.Title>{t`No mail found`}</EmptyState.Title>
        </EmptyState.Content>
      </EmptyState.Root>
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
            thread={toWschatTimelineThread(thread, rowTitles)}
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
