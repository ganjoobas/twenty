import { type EmailAttachment } from 'twenty-shared/types';

import { type ConnectedAccountSender } from '@/accounts/types/ConnectedAccountSender';
import { type EmailRecipientsByFieldId } from '@/activities/emails/recipients/types/EmailRecipientsByFieldId';
import { type WschatMailDraftOriginal } from '@/wschat/types/WschatMailDraftOriginal';

export type EmailComposerDraft = {
  recipientsByFieldId: EmailRecipientsByFieldId;
  subject: string;
  body: string;
  files: EmailAttachment[];
  pickedSender: {
    defaultConnectedAccountId: string;
    sender: ConnectedAccountSender;
  } | null;
  pendingAppSend: {
    emailKey: string;
    idempotencyKey: string;
  } | null;
  wschatMailOriginal?: WschatMailDraftOriginal | null;
};
