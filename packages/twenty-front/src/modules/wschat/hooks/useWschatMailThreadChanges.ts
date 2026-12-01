import { useLingui } from '@lingui/react/macro';
import { isDefined } from 'twenty-shared/utils';
import { useToast } from 'twenty-ui/components/feedback';

import { dispatchBrowserEvent } from '@/browser-event/utils/dispatchBrowserEvent';
import { getToastOptionsFromError } from '@/error-handler/utils/getToastOptionsFromError';
import { useApolloCoreClient } from '@/object-metadata/hooks/useApolloCoreClient';
import { WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME } from '@/wschat/constants/WschatMailChangedBrowserEventName';
import {
  DELETE_MY_MAIL_THREADS,
  RESTORE_MY_MAIL_THREADS,
} from '@/wschat/graphql/myMailTrash';
import {
  type WschatDeleteMyMailThreadsMutationResult,
  type WschatMailThreadChange,
  type WschatMailThreadChangeReason,
  type WschatRestoreMyMailThreadsMutationResult,
} from '@/wschat/types/WschatMailTrash';
import { summarizeWschatMailChanges } from '@/wschat/utils/summarizeWschatMailChanges';

type WschatMailChangeKind = 'delete' | 'restore';

// What the batches that went through changed, and what stopped the rest (null: nothing)
type WschatMailBatchesOutcome = {
  changes: WschatMailThreadChange[];
  error: unknown;
};

// TIMELINE_THREADS_MAX_PAGE_SIZE of the server
const WSCHAT_MAIL_THREAD_CHANGES_BATCH_SIZE = 50;

// Resolves with whether every thread was changed; the toast tells the person the details
export const useWschatMailThreadChanges = () => {
  const { t } = useLingui();
  const apolloCoreClient = useApolloCoreClient();
  const { enqueueToast } = useToast();

  // One code, three situations: deleted in the CRM only, not deleted at all, restored in the CRM only
  const notSupportedTexts = {
    deletedInCrmOnly: t({
      message:
        'Deleted only in the CRM: this mailbox cannot be changed from here.',
      context: 'wschat.mail',
    }),
    notDeleted: t({
      message:
        'This mailbox cannot be changed from here. You can delete it only in the CRM.',
      context: 'wschat.mail',
    }),
    restoredInCrmOnly: t({
      message:
        'Restored only in the CRM: take the message out of the trash in your mail app.',
      context: 'wschat.mail',
    }),
  };

  const reasonTexts: Record<
    Exclude<WschatMailThreadChangeReason, 'MAILBOX_NOT_SUPPORTED'>,
    string
  > = {
    MAILBOX_TRASH_NOT_FOUND: t({
      message: 'The mailbox has no trash folder.',
      context: 'wschat.mail',
    }),
    MAILBOX_MOVE_FAILED: t({
      message: 'The mail server refused to move the message.',
      context: 'wschat.mail',
    }),
    MAILBOX_UNREACHABLE: t({
      message: 'Could not connect to the mailbox. Try again later.',
      context: 'wschat.mail',
    }),
    MESSAGE_MOVED_IN_MAILBOX: t({
      message:
        'The message is no longer where it was in the mailbox. You can delete it only in the CRM.',
      context: 'wschat.mail',
    }),
    MESSAGE_GONE_FROM_MAILBOX: t({
      message: 'Restored in the CRM; the message is no longer in the mailbox.',
      context: 'wschat.mail',
    }),
  };

  const describeReason = (
    kind: WschatMailChangeKind,
    isFailed: boolean,
    reason: WschatMailThreadChangeReason,
  ) => {
    if (reason !== 'MAILBOX_NOT_SUPPORTED') {
      return reasonTexts[reason];
    }

    if (kind === 'restore') {
      return notSupportedTexts.restoredInCrmOnly;
    }

    return isFailed
      ? notSupportedTexts.notDeleted
      : notSupportedTexts.deletedInCrmOnly;
  };

  const showSummary = (
    kind: WschatMailChangeKind,
    changes: WschatMailThreadChange[],
  ): boolean => {
    const summary = summarizeWschatMailChanges(changes);

    switch (summary.kind) {
      case 'nothing':
        enqueueToast({
          status: 'info',
          children: t({
            message: 'This conversation is not in your mailboxes',
            context: 'wschat.mail',
          }),
        });
        break;
      case 'done':
        enqueueToast({
          status: 'success',
          children:
            kind === 'delete'
              ? t({ message: 'Moved to the trash', context: 'wschat.mail' })
              : t({ message: 'Restored', context: 'wschat.mail' }),
        });
        break;
      case 'crmOnly':
        enqueueToast({
          status: 'warning',
          children: describeReason(kind, false, summary.reason),
        });
        break;
      case 'failed':
        enqueueToast({
          status: 'error',
          children:
            kind === 'delete'
              ? t({
                  message: 'Not everything was deleted',
                  context: 'wschat.mail',
                })
              : t({
                  message: 'Not everything was restored',
                  context: 'wschat.mail',
                }),
          description: isDefined(summary.reason)
            ? describeReason(kind, true, summary.reason)
            : undefined,
        });
        break;
    }

    return summary.kind === 'done' || summary.kind === 'crmOnly';
  };

  // A batch that fails after others went through: what was done is reported as usual, and
  // the person is told the rest was not
  const run = async (
    kind: WschatMailChangeKind,
    request: () => Promise<WschatMailBatchesOutcome>,
  ): Promise<boolean> => {
    const { changes, error } = await request();

    try {
      if (!isDefined(error)) {
        return showSummary(kind, changes);
      }

      if (changes.length === 0) {
        const toastOptions = getToastOptionsFromError({ error });

        if (isDefined(toastOptions)) {
          enqueueToast({ ...toastOptions, status: 'error' });
        }

        return false;
      }

      const isChanged = showSummary(kind, changes);

      enqueueToast({
        status: 'error',
        children: t({
          message: 'Not all messages were processed. Try again.',
          context: 'wschat.mail',
        }),
      });

      return isChanged;
    } finally {
      dispatchBrowserEvent(WSCHAT_MAIL_CHANGED_BROWSER_EVENT_NAME);
    }
  };

  // The server takes at most one page of threads per call; a selection can be larger
  const changeInBatches = async (
    messageThreadIds: string[],
    changeBatch: (
      batch: string[],
    ) => Promise<WschatMailThreadChange[] | undefined>,
  ): Promise<WschatMailBatchesOutcome> => {
    const changes: WschatMailThreadChange[] = [];

    try {
      for (
        let start = 0;
        start < messageThreadIds.length;
        start += WSCHAT_MAIL_THREAD_CHANGES_BATCH_SIZE
      ) {
        changes.push(
          ...((await changeBatch(
            messageThreadIds.slice(
              start,
              start + WSCHAT_MAIL_THREAD_CHANGES_BATCH_SIZE,
            ),
          )) ?? []),
        );
      }
    } catch (error) {
      return { changes, error };
    }

    return { changes, error: null };
  };

  const deleteThreads = (messageThreadIds: string[], alsoInMailbox: boolean) =>
    run('delete', () =>
      changeInBatches(messageThreadIds, async (batch) => {
        const { data } =
          await apolloCoreClient.mutate<WschatDeleteMyMailThreadsMutationResult>(
            {
              mutation: DELETE_MY_MAIL_THREADS,
              variables: { messageThreadIds: batch, alsoInMailbox },
            },
          );

        return data?.deleteMyMailThreads;
      }),
    );

  const restoreThreads = (messageThreadIds: string[]) =>
    run('restore', () =>
      changeInBatches(messageThreadIds, async (batch) => {
        const { data } =
          await apolloCoreClient.mutate<WschatRestoreMyMailThreadsMutationResult>(
            {
              mutation: RESTORE_MY_MAIL_THREADS,
              variables: { messageThreadIds: batch },
            },
          );

        return data?.restoreMyMailThreads;
      }),
    );

  return { deleteThreads, restoreThreads };
};
