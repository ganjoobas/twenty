import { MyMailTrashResolver } from 'src/engine/core-modules/messaging/my-mail-trash.resolver';
import {
  WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER,
  WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-data-model.constant';

const buildResolver = ({
  isFieldActive,
  providers,
}: {
  isFieldActive: boolean;
  providers: string[];
}) =>
  new MyMailTrashResolver(
    {
      getOrRecompute: async () => ({
        flatFieldMetadataMaps: {
          byUniversalIdentifier: isFieldActive
            ? {
                [WSCHAT_MAIL_TRASH_LABELS_FIELD_UNIVERSAL_IDENTIFIER]: {
                  isActive: true,
                },
                [WSCHAT_MAIL_TRASH_EXTERNAL_ID_FIELD_UNIVERSAL_IDENTIFIER]: {
                  isActive: true,
                },
              }
            : {},
        },
      }),
    } as never,
    {
      findOwnMailChannels: async () => ({
        channelByMessageChannelId: new Map(
          providers.map((provider, index) => [
            `channel-${index}`,
            { provider },
          ]),
        ),
      }),
    } as never,
    {} as never,
    {} as never,
  );

const WORKSPACE = { id: 'workspace-1', trashRetentionDays: 14 } as never;

describe('MyMailTrashResolver.getMyMailTrash', () => {
  it.each([
    [false, ['imap_smtp_caldav'], false],
    [true, ['google'], false],
    [true, ['google', 'imap_smtp_caldav'], true],
  ])(
    'field active %s, own mailboxes %j: deleting in the mailbox offered %s',
    async (isFieldActive, providers, canDeleteInMailbox) => {
      const resolver = buildResolver({ isFieldActive, providers });

      expect(await resolver.getMyMailTrash('me', WORKSPACE)).toEqual({
        canDeleteInMailbox,
        retentionDays: 14,
      });
    },
  );
});
