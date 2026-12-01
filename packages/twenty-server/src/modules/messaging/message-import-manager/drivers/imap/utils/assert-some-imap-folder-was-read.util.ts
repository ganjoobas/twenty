import {
  MessageImportDriverException,
  MessageImportDriverExceptionCode,
} from 'src/modules/messaging/message-import-manager/drivers/exceptions/message-import-driver.exception';
import { type GetMessageListsResponse } from 'src/modules/messaging/message-import-manager/types/get-message-lists-response.type';

// Folders were to be read and none could be: an empty answer would pass for a full sync with nothing
// in the mailbox and delete every message of it, so it is reported as a failure to retry later
export const assertSomeImapFolderWasRead = (
  messageLists: GetMessageListsResponse,
): GetMessageListsResponse => {
  if (messageLists.length === 0) {
    throw new MessageImportDriverException(
      'No folder of the mailbox could be read',
      MessageImportDriverExceptionCode.TEMPORARY_ERROR,
    );
  }

  return messageLists;
};
