import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Button } from 'twenty-ui/primitives/input';
import { Dialog } from 'twenty-ui/primitives/surfaces';

import { DialogInstance } from '@/ui/layout/dialog/components/DialogInstance';
import { useDialog } from '@/ui/layout/dialog/hooks/useDialog';
import { useWschatMailThreadChanges } from '@/wschat/hooks/useWschatMailThreadChanges';
import { useWschatMailTrash } from '@/wschat/hooks/useWschatMailTrash';

type WschatMailDeleteDialogProps = {
  dialogId: string;
  messageThreadIds: string[];
  // Called exactly once per opening, when the dialog is gone: after the request, or on cancel
  onFinished?: (isDeleted: boolean) => void;
};

// «Удалить переписку?»: only in the CRM, or in the mailbox too when the server offers it (bridge README,
// "Mail"). Built on DialogInstance rather than ConfirmationDialog, which cannot stay open while a request runs
export const WschatMailDeleteDialog = ({
  dialogId,
  messageThreadIds,
  onFinished,
}: WschatMailDeleteDialogProps) => {
  const { t } = useLingui();
  const { closeDialog } = useDialog();
  const { canDeleteInMailbox, retentionDays: retentionInDays } =
    useWschatMailTrash();
  const { deleteThreads } = useWschatMailThreadChanges();
  const [isPending, setIsPending] = useState(false);

  const days = plural(retentionInDays, { one: '# day', other: '# days' });

  const handleDelete = async (alsoInMailbox: boolean) => {
    if (isPending) {
      return;
    }

    setIsPending(true);

    let isDeleted = false;

    try {
      isDeleted = await deleteThreads(messageThreadIds, alsoInMailbox);
    } finally {
      setIsPending(false);
      closeDialog(dialogId);
      onFinished?.(isDeleted);
    }
  };

  const handleCancel = () => {
    closeDialog(dialogId);
    onFinished?.(false);
  };

  const trashText = t({
    message: `It goes to the trash and can be restored from there. The trash keeps it for ${days}.`,
    context: 'wschat.mail',
  });
  const mailboxText = t({
    message: 'In the mailbox, the message goes to its own trash too.',
    context: 'wschat.mail',
  });

  return (
    <DialogInstance
      dialogId={dialogId}
      dismissible={!isPending}
      onClose={() => onFinished?.(false)}
      onEnter={() => handleDelete(false)}
      renderInDocumentBody
    >
      {({ onKeyDown }) => (
        <Dialog.Popup
          onKeyDown={onKeyDown}
          data-globally-prevent-click-outside
          size="sm"
        >
          <Dialog.Header>
            <Dialog.Title>
              {t({ message: 'Delete conversation?', context: 'wschat.mail' })}
            </Dialog.Title>
            <Dialog.Description render={<div />}>
              {canDeleteInMailbox ? `${trashText} ${mailboxText}` : trashText}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button
              fullWidth
              variant="outline"
              disabled={isPending}
              onClick={handleCancel}
            >{t`Cancel`}</Button>
            {canDeleteInMailbox && (
              <Button
                fullWidth
                variant="outline"
                color="danger"
                disabled={isPending}
                onClick={() => handleDelete(true)}
              >
                {t({ message: 'In the mailbox too', context: 'wschat.mail' })}
              </Button>
            )}
            <Button
              fullWidth
              variant="solid"
              color="danger"
              disabled={isPending}
              onClick={() => handleDelete(false)}
            >
              {t({ message: 'Only in CRM', context: 'wschat.mail' })}
            </Button>
          </Dialog.Footer>
        </Dialog.Popup>
      )}
    </DialogInstance>
  );
};
