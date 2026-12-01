import { styled } from '@linaria/react';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { isDefined } from 'twenty-shared/utils';
import { IconRefresh } from 'twenty-ui/icon';
import { Button } from 'twenty-ui/primitives/input';
import { themeCssVariables } from 'twenty-ui/theme';

import { ActivityList } from '@/activities/components/ActivityList';
import { CustomResolverFetchMoreLoader } from '@/activities/components/CustomResolverFetchMoreLoader';
import { SkeletonLoader } from '@/activities/components/SkeletonLoader';
import { AnimatedPlaceholder } from '@/ui/feedback/empty-state/components/AnimatedPlaceholder/AnimatedPlaceholder';
import { EmptyState } from '@/ui/feedback/empty-state/components/EmptyState';
import { ErrorState } from '@/ui/feedback/empty-state/components/ErrorState';
import { useDialog } from '@/ui/layout/dialog/hooks/useDialog';
import { WschatMailDeleteDialog } from '@/wschat/components/WschatMailDeleteDialog';
import { WschatMailEmptyState } from '@/wschat/components/WschatMailEmptyState';
import { WschatMailThreadRow } from '@/wschat/components/WschatMailThreadRow';
import { useWschatMailboxStatus } from '@/wschat/hooks/useWschatMailboxStatus';
import { useWschatMailRefresh } from '@/wschat/hooks/useWschatMailRefresh';
import { useWschatMailThreadChanges } from '@/wschat/hooks/useWschatMailThreadChanges';
import { useWschatMailTrash } from '@/wschat/hooks/useWschatMailTrash';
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
  flex-direction: column;
  gap: ${themeCssVariables.spacing[3]};
  min-height: 0;
  padding: ${themeCssVariables.spacing[4]};
`;

const StyledTrashHint = styled.div`
  color: ${themeCssVariables.font.color.tertiary};
  font-size: ${themeCssVariables.font.size.sm};
`;

const WSCHAT_MAIL_DELETE_DIALOG_ID = 'wschat-mail-delete-thread';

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
  const { retentionDays: retentionInDays } = useWschatMailTrash();
  const { restoreThreads } = useWschatMailThreadChanges();
  const { openDialog } = useDialog();
  const [threadIdToDelete, setThreadIdToDelete] = useState<string | null>(null);
  const [restoringThreadId, setRestoringThreadId] = useState<string | null>(
    null,
  );
  const isTrash = box === 'TRASH';

  const handleDelete = (messageThreadId: string) => {
    setThreadIdToDelete(messageThreadId);
    openDialog(WSCHAT_MAIL_DELETE_DIALOG_ID);
  };

  const handleRestore = async (messageThreadId: string) => {
    setRestoringThreadId(messageThreadId);

    try {
      await restoreThreads([messageThreadId]);
    } finally {
      setRestoringThreadId(null);
    }
  };

  useWschatMailRefresh({ refresh: refreshFirstPage, isPaused: isTyping });

  const days = plural(retentionInDays, { one: '# day', other: '# days' });
  const trashHint = t({
    message: `Mail stays in the trash for ${days}, then it is deleted for good.`,
    context: 'wschat.mail',
  });

  // The mailbox status explains an empty inbox, not an empty trash
  if (
    firstQueryLoading ||
    (threads.length === 0 && statusLoading && !isTrash)
  ) {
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

  if (threads.length === 0 && isTrash) {
    return (
      <EmptyState.Root>
        <AnimatedPlaceholder type="noDeletedRecord" />
        <EmptyState.Content>
          <EmptyState.Title>
            {t({ message: 'The trash is empty', context: 'wschat.mail' })}
          </EmptyState.Title>
          <EmptyState.Description>{trashHint}</EmptyState.Description>
        </EmptyState.Content>
      </EmptyState.Root>
    );
  }

  if (threads.length === 0) {
    return <WschatMailEmptyState status={status} />;
  }

  return (
    <StyledContainer>
      {isTrash && <StyledTrashHint>{trashHint}</StyledTrashHint>}
      <ActivityList isScrollable>
        {threads.map((thread) => (
          <WschatMailThreadRow
            key={thread.id}
            thread={toWschatTimelineThread(thread, rowTitles)}
            isInTrash={isTrash}
            isDisabled={restoringThreadId === thread.id}
            onDelete={handleDelete}
            onRestore={handleRestore}
          />
        ))}
        <CustomResolverFetchMoreLoader
          loading={isFetchingMore}
          onLastRowVisible={fetchMoreThreads}
        />
      </ActivityList>
      <WschatMailDeleteDialog
        dialogId={WSCHAT_MAIL_DELETE_DIALOG_ID}
        messageThreadIds={threadIdToDelete === null ? [] : [threadIdToDelete]}
      />
    </StyledContainer>
  );
};
