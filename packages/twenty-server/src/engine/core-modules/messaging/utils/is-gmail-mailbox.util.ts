import { isNonEmptyString } from '@sniptt/guards';
import { ConnectedAccountProvider } from 'twenty-shared/types';

import { type ConnectedAccountEntity } from 'src/engine/metadata-modules/connected-account/entities/connected-account.entity';

const GMAIL_IMAP_HOSTS = new Set(['imap.gmail.com', 'imap.googlemail.com']);

type MailboxAccount = Pick<
  ConnectedAccountEntity,
  'provider' | 'connectionParameters'
>;

// From the saved settings, so no other mail server is ever contacted to find out
export const isGmailImapAccount = (account: MailboxAccount): boolean => {
  const host = account.connectionParameters?.IMAP?.host;

  return (
    account.provider === ConnectedAccountProvider.IMAP_SMTP_CALDAV &&
    isNonEmptyString(host) &&
    GMAIL_IMAP_HOSTS.has(host.trim().toLowerCase().replace(/\.$/, ''))
  );
};

export const isGmailMailbox = (account: MailboxAccount): boolean =>
  account.provider === ConnectedAccountProvider.GOOGLE ||
  isGmailImapAccount(account);
