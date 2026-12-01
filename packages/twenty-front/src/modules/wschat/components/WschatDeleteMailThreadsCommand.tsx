import { useEffect } from 'react';

import { useHeadlessCommandContextApi } from '@/command-menu-item/engine-command/hooks/useHeadlessCommandContextApi';
import { useIsHeadlessEngineCommandEffectInitialized } from '@/command-menu-item/engine-command/hooks/useIsHeadlessEngineCommandEffectInitialized';
import { useUnmountCommand } from '@/command-menu-item/engine-command/hooks/useUnmountEngineCommand';
import { CommandComponentInstanceContext } from '@/command-menu-item/engine-command/states/contexts/CommandComponentInstanceContext';
import { useSidePanelMenu } from '@/side-panel/hooks/useSidePanelMenu';
import { useDialog } from '@/ui/layout/dialog/hooks/useDialog';
import { useAvailableComponentInstanceIdOrThrow } from '@/ui/utilities/state/component-state/hooks/useAvailableComponentInstanceIdOrThrow';
import { WschatMailDeleteDialog } from '@/wschat/components/WschatMailDeleteDialog';

// «Удалить» on a mail thread asks the «Почта» question instead of soft-deleting the shared thread
// for every mailbox (bridge README, "Mail"); the list reloads on the change event
export const WschatDeleteMailThreadsCommand = () => {
  const { selectedRecords } = useHeadlessCommandContextApi();
  const commandMenuItemId = useAvailableComponentInstanceIdOrThrow(
    CommandComponentInstanceContext,
  );
  const { isInitializedRef, setIsInitialized } =
    useIsHeadlessEngineCommandEffectInitialized();
  const unmountCommand = useUnmountCommand();
  const { openDialog } = useDialog();
  const { closeSidePanelMenu } = useSidePanelMenu();
  const dialogId = `wschat-mail-delete-command-${commandMenuItemId}`;

  useEffect(() => {
    if (isInitializedRef.current) {
      return;
    }

    setIsInitialized(true);
    openDialog(dialogId);
  }, [isInitializedRef, setIsInitialized, openDialog, dialogId]);

  const handleFinished = (isDeleted: boolean) => {
    if (isDeleted) {
      closeSidePanelMenu();
    }

    unmountCommand(commandMenuItemId);
  };

  return (
    <WschatMailDeleteDialog
      dialogId={dialogId}
      messageThreadIds={selectedRecords.map(({ id }) => id)}
      onFinished={handleFinished}
    />
  );
};
