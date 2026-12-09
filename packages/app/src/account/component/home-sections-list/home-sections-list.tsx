import { AccountTypeEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { LegendList } from '@legendapp/list/react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenChrome, useScreenChromeScrollProps } from '@rnw-community/react-native-screen-chrome';
import { isDefined } from '@rnw-community/shared';

import { FLOATING_TAB_BAR_HEIGHT, FLOATING_TAB_BAR_MARGIN } from '../../../@generic/constant/floating-tab-bar.constant';
import { useCollapsibleChromeScroll } from '../../../@generic/hook/use-collapsible-chrome-scroll.hook';
import { useScreenChromeStickyList } from '../../../@generic/hook/use-screen-chrome-sticky-list.hook';
import { decimalPlacesAtom, defaultInstrumentIdAtom } from '../../../settings/constants/settings-atoms.constant';
import { COLLAPSIBLE_NET_WORTH_HEADER_SCROLL_SPACER_MIN_ACCOUNT_COUNT } from '../../constant/collapsible-net-worth-header-scroll-spacer.constant';
import { HomeListItemKindEnum } from '../../enum/home-list-item-kind.enum';
import { isAccountTypeSection } from '../../type-guard/is-account-type-section.type-guard';
import { isCashSection } from '../../type-guard/is-cash-section.type-guard';
import { isDebtSection } from '../../type-guard/is-debt-section.type-guard';
import { isHomeHolding } from '../../type-guard/is-home-holding.type-guard';
import { isInstitutionGroup } from '../../type-guard/is-institution-group.type-guard';
import { CollapsibleNetWorthHeaderScrollSpacer } from '../collapsible-net-worth-header-scroll-spacer/collapsible-net-worth-header-scroll-spacer';
import { HomeEmptyState } from '../home-empty-state/home-empty-state';
import { HomeSectionFooter } from '../home-section-footer/home-section-footer';
import { HomeSectionHeader } from '../home-section-header/home-section-header';
import { HomeSectionRow } from '../home-section-row/home-section-row';

import type { HomeAccountBalanceInterface } from '../../interface/home-account-balance.interface';
import type { HomeHoldingReturnsInterface } from '../../interface/home-holding-returns.interface';
import type { HomeSectionInterface } from '../../interface/home-section.interface';
import type { HomeListItemType } from '../../type/home-list-item.type';
import type { ReactElement } from 'react';

const AnimatedLegendList = Animated.createAnimatedComponent(LegendList<HomeListItemType>);
const LIST_HORIZONTAL_PADDING = 16;
const ESTIMATED_ITEM_SIZE = 64;

const keyExtractor = (item: HomeListItemType): string => item.id;

const getItemType = (item: HomeListItemType): HomeListItemKindEnum => item.type;

const getSectionKey = (section: HomeSectionInterface): string =>
    isAccountTypeSection(section) ? `${section.kind}-${section.type}` : section.kind;

const getRowItemId = (item: HomeSectionInterface['data'][number]): string => {
    if (isInstitutionGroup(item)) {
        return `institution-${item.integrationId}`;
    }

    return isHomeHolding(item) ? `holding-${item.instrument.id}` : `account-${item.id}`;
};

const getRowItemType = (
    item: HomeSectionInterface['data'][number],
    section: HomeSectionInterface
): Exclude<HomeListItemKindEnum, HomeListItemKindEnum.HEADER | HomeListItemKindEnum.FOOTER> => {
    if (isInstitutionGroup(item) && item.accounts.length === 1 && item.accounts[0].type !== AccountTypeEnum.STOCKS) {
        return HomeListItemKindEnum.INSTITUTION_ACCOUNT;
    }

    if (isInstitutionGroup(item)) {
        return HomeListItemKindEnum.INSTITUTION;
    }

    if (isHomeHolding(item)) {
        return HomeListItemKindEnum.HOLDING;
    }

    if (isCashSection(section) && section.data.length === 1) {
        return HomeListItemKindEnum.CASH_SINGLE;
    }

    if (isDebtSection(section)) {
        return HomeListItemKindEnum.DEBT;
    }

    return HomeListItemKindEnum.ACCOUNT;
};

const buildHomeListData = (sections: HomeSectionInterface[]) => {
    const items: HomeListItemType[] = sections.flatMap(section => {
        const sectionKey = getSectionKey(section);

        return [
            { id: `header-${sectionKey}`, type: HomeListItemKindEnum.HEADER, section },
            ...section.data.map((item, index) => ({
                id: getRowItemId(item),
                type: getRowItemType(item, section),
                item,
                index,
                section
            })),
            ...(isCashSection(section) ? [{ id: `footer-${sectionKey}`, type: HomeListItemKindEnum.FOOTER as const, section }] : [])
        ];
    });

    return {
        items,
        stickyHeaderIndices: items.flatMap((item, index) => (item.type === HomeListItemKindEnum.HEADER ? [index] : []))
    };
};

const renderHomeListItem = (
    item: HomeListItemType,
    balancesByAccountId: ReadonlyMap<number, HomeAccountBalanceInterface>,
    holdingReturns: HomeHoldingReturnsInterface
) => {
    if (item.type === HomeListItemKindEnum.HEADER) {
        return <HomeSectionHeader section={item.section} holdingReturns={holdingReturns} />;
    }

    if (item.type === HomeListItemKindEnum.FOOTER) {
        return <HomeSectionFooter section={item.section} />;
    }

    return (
        <HomeSectionRow
            item={item.item}
            index={item.index}
            section={item.section}
            balancesByAccountId={balancesByAccountId}
            holdingReturns={holdingReturns}
        />
    );
};

interface Props {
    readonly sections: HomeSectionInterface[];
    readonly activeAccountCount: number;
    readonly isLoading: boolean;
    readonly bottomInset: number;
    readonly balancesByAccountId: ReadonlyMap<number, HomeAccountBalanceInterface>;
    readonly holdingReturns: HomeHoldingReturnsInterface;
    readonly listHeaderComponent?: ReactElement;
}

export const HomeSectionsList = ({
    sections,
    activeAccountCount,
    isLoading,
    bottomInset,
    balancesByAccountId,
    holdingReturns,
    listHeaderComponent
}: Props) => {
    const decimalPlaces = useAtomValue(decimalPlacesAtom);
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const { top } = useSafeAreaInsets();
    const { config } = useScreenChrome();
    const { onScroll } = useCollapsibleChromeScroll();
    const collapsedHeaderHeight = config.collapsedHeaderHeight ?? config.headerHeight;
    const listStyle = { marginTop: top + collapsedHeaderHeight };
    const { ref: refScrollView, ...scrollProps } = useScreenChromeScrollProps({
        includeTopSafeArea: false,
        contentInsetTop: config.headerHeight - collapsedHeaderHeight,
        contentContainerStyle: {
            paddingBottom: FLOATING_TAB_BAR_HEIGHT + FLOATING_TAB_BAR_MARGIN * 2 + bottomInset,
            paddingHorizontal: LIST_HORIZONTAL_PADDING,
            flexGrow: 1
        }
    });
    const listFooterComponent =
        activeAccountCount > COLLAPSIBLE_NET_WORTH_HEADER_SCROLL_SPACER_MIN_ACCOUNT_COUNT ? (
            <CollapsibleNetWorthHeaderScrollSpacer />
        ) : null;
    const listEmptyComponent = isLoading || activeAccountCount > 0 ? null : HomeEmptyState;
    const { items: flatItems, stickyHeaderIndices } = buildHomeListData(sections);
    const extraData = {
        holdingReturns,
        balancesByAccountId,
        settingsKey: `${defaultInstrumentId}-${decimalPlaces}`
    };
    const { handleListRef, onMetricsChange, publish, stickyHeaderConfig } = useScreenChromeStickyList(
        {
            indices: stickyHeaderIndices,
            horizontalInset: LIST_HORIZONTAL_PADDING,
            contentKey: sections,
            extraContentKey: extraData,
            renderHeader: position => {
                const section = sections.at(position);

                return isDefined(section) ? <HomeSectionHeader section={section} holdingReturns={holdingReturns} /> : null;
            }
        },
        config.headerHeight - collapsedHeaderHeight,
        collapsedHeaderHeight
    );
    const renderItem = ({ item }: { item: HomeListItemType }) => renderHomeListItem(item, balancesByAccountId, holdingReturns);

    return (
        <AnimatedLegendList
            data={flatItems}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            estimatedItemSize={ESTIMATED_ITEM_SIZE}
            stickyHeaderIndices={stickyHeaderIndices}
            extraData={extraData}
            {...scrollProps}
            refScrollView={refScrollView}
            ref={handleListRef}
            onMetricsChange={onMetricsChange}
            onItemSizeChanged={publish}
            onViewableItemsChanged={publish}
            stickyHeaderConfig={stickyHeaderConfig}
            showsVerticalScrollIndicator={false}
            recycleItems
            ListHeaderComponent={listHeaderComponent}
            ListFooterComponent={listFooterComponent}
            ListEmptyComponent={listEmptyComponent}
            onScroll={onScroll}
            style={listStyle}
        />
    );
};
