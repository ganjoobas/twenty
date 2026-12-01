import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { IconMail } from 'twenty-ui/icon';
import { useTheme, themeCssVariables } from 'twenty-ui/theme';

import { PageCardHeader } from '@/ui/layout/page/components/PageCardHeader';
import { PageCardLayout } from '@/ui/layout/page/components/PageCardLayout';
import { TabList } from '@/ui/layout/tab-list/components/TabList';
import { TabListRoot } from '@/ui/layout/tab-list/components/TabListRoot';
import { useTabListActiveTabId } from '@/ui/layout/tab-list/hooks/useTabListActiveTabId';
import { PageTitle } from '@/ui/utilities/page-title/components/PageTitle';
import { WschatMailComposeButton } from '@/wschat/components/WschatMailComposeButton';
import { WschatMailList } from '@/wschat/components/WschatMailList';
import { WschatMailSearchInput } from '@/wschat/components/WschatMailSearchInput';
import { useWschatMailSearch } from '@/wschat/hooks/useWschatMailSearch';
import { type WschatMailBox } from '@/wschat/types/WschatMyTimelineThread';

const WSCHAT_MAIL_TAB_LIST_ID = 'wschat-mail-boxes';
const WSCHAT_MAIL_BOXES: WschatMailBox[] = ['INBOX', 'SENT', 'ALL'];

const StyledHeaderActions = styled.div`
  align-items: center;
  display: flex;
  gap: ${themeCssVariables.spacing[2]};
  justify-content: flex-end;
  min-width: 0;
`;

const StyledTabBar = styled.div`
  padding: 0 ${themeCssVariables.spacing[3]};
`;

// «Почта» (WSCHAT.md): the viewer's own mailboxes; the server never returns a colleague's mail
export const WschatMailPage = () => {
  const { t } = useLingui();
  const theme = useTheme();
  const title = t({ message: 'Mail', context: 'wschat.mail' });
  const { inputValue, setInputValue, search, isTyping } = useWschatMailSearch();

  const activeBox =
    useTabListActiveTabId<WschatMailBox>({
      componentInstanceId: WSCHAT_MAIL_TAB_LIST_ID,
      visibleTabIds: WSCHAT_MAIL_BOXES,
      defaultTabId: 'INBOX',
      behaveAsLinks: false,
    }) ?? 'INBOX';

  const tabs = [
    { id: 'INBOX', title: t({ message: 'Inbox', context: 'wschat.mail' }) },
    { id: 'SENT', title: t({ message: 'Sent', context: 'wschat.mail' }) },
    { id: 'ALL', title: t({ message: 'All', context: 'wschat.mail' }) },
  ];

  return (
    <>
      <PageTitle title={title} />
      <TabListRoot componentInstanceId={WSCHAT_MAIL_TAB_LIST_ID}>
        <PageCardLayout
          header={
            <PageCardHeader
              icon={<IconMail size={theme.icon.size.md} />}
              title={title}
              actionButton={
                <StyledHeaderActions>
                  <WschatMailSearchInput
                    value={inputValue}
                    onChange={setInputValue}
                  />
                  <WschatMailComposeButton />
                </StyledHeaderActions>
              }
            />
          }
          secondaryBar={
            <StyledTabBar>
              <TabList
                aria-label={title}
                tabs={tabs}
                behaveAsLinks={false}
                componentInstanceId={WSCHAT_MAIL_TAB_LIST_ID}
                defaultActiveTabId="INBOX"
              />
            </StyledTabBar>
          }
        >
          <WschatMailList
            key={activeBox}
            box={activeBox}
            search={search}
            isTyping={isTyping}
          />
        </PageCardLayout>
      </TabListRoot>
    </>
  );
};
