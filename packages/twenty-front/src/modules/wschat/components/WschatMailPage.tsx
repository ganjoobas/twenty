import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { IconMail } from 'twenty-ui/icon';
import { useTheme, themeCssVariables } from 'twenty-ui/theme';

import { SkeletonLoader } from '@/activities/components/SkeletonLoader';
import { PageCardHeader } from '@/ui/layout/page/components/PageCardHeader';
import { PageCardLayout } from '@/ui/layout/page/components/PageCardLayout';
import { TabList } from '@/ui/layout/tab-list/components/TabList';
import { TabListRoot } from '@/ui/layout/tab-list/components/TabListRoot';
import { useTabListActiveTabId } from '@/ui/layout/tab-list/hooks/useTabListActiveTabId';
import { PageTitle } from '@/ui/utilities/page-title/components/PageTitle';
import { WschatMailComposeButton } from '@/wschat/components/WschatMailComposeButton';
import { WschatMailLabelFilter } from '@/wschat/components/WschatMailLabelFilter';
import { WschatMailList } from '@/wschat/components/WschatMailList';
import { WschatMailSearchInput } from '@/wschat/components/WschatMailSearchInput';
import { useWschatMailLabels } from '@/wschat/hooks/useWschatMailLabels';
import { useWschatMailSearch } from '@/wschat/hooks/useWschatMailSearch';
import { type WschatMailBox } from '@/wschat/types/WschatMyTimelineThread';
import { buildWschatMailLabelOptions } from '@/wschat/utils/buildWschatMailLabelOptions';

const WSCHAT_MAIL_TAB_LIST_ID = 'wschat-mail-boxes';
const WSCHAT_MAIL_BOXES: WschatMailBox[] = ['INBOX', 'SENT', 'ALL', 'TRASH'];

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

// Many folders scroll sideways inside the bar instead of pushing past the card's edge
const StyledLabelBar = styled.div`
  box-sizing: border-box;
  flex-shrink: 0;
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  padding: ${themeCssVariables.spacing[3]} ${themeCssVariables.spacing[4]} 0;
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

  const { categories, folderNames, isFirstLoad } = useWschatMailLabels();
  const [chosenLabelValue, setChosenLabelValue] = useState<string | null>(null);
  const allTitle = t({ message: 'All', context: 'wschat.mail' });
  const labelOptions = buildWschatMailLabelOptions({
    categories,
    folderNames,
    categoryTitles: {
      PRIMARY: t({ message: 'Primary', context: 'wschat.mail' }),
      PROMOTIONS: t({ message: 'Promotions', context: 'wschat.mail' }),
      SOCIAL: t({ message: 'Social', context: 'wschat.mail' }),
      UPDATES: t({ message: 'Updates', context: 'wschat.mail' }),
      FORUMS: t({ message: 'Forums', context: 'wschat.mail' }),
    },
    allTitle,
  });
  // A choice that is no longer offered falls back to the first option
  const selectedLabelOption =
    labelOptions.find(({ value }) => value === chosenLabelValue) ??
    labelOptions[0];
  // A search looks through the whole inbox, as in Gmail; clearing it brings the choice back
  const isLabelBarShown =
    activeBox === 'INBOX' && labelOptions.length > 0 && search === null;
  const activeLabel = isLabelBarShown
    ? (selectedLabelOption?.label ?? null)
    : null;

  const tabs = [
    { id: 'INBOX', title: t({ message: 'Inbox', context: 'wschat.mail' }) },
    { id: 'SENT', title: t({ message: 'Sent', context: 'wschat.mail' }) },
    { id: 'ALL', title: allTitle },
    { id: 'TRASH', title: t({ message: 'Trash', context: 'wschat.mail' }) },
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
          {isLabelBarShown && (
            <StyledLabelBar>
              <WschatMailLabelFilter
                ariaLabel={t({
                  message: 'Sort inbox',
                  context: 'wschat.mail',
                })}
                options={labelOptions}
                value={selectedLabelOption.value}
                onChange={setChosenLabelValue}
              />
            </StyledLabelBar>
          )}
          {isFirstLoad ? (
            <SkeletonLoader />
          ) : (
            <WschatMailList
              key={`${activeBox}:${activeLabel === null ? '' : JSON.stringify(activeLabel)}`}
              box={activeBox}
              label={activeLabel}
              search={search}
              isTyping={isTyping}
            />
          )}
        </PageCardLayout>
      </TabListRoot>
    </>
  );
};
