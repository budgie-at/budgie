import { useAtomValue } from '@effect/atom-react/Hooks';
import { SectionList } from '@legendapp/list/section-list';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenChrome, useScreenChromeScrollProps } from '@rnw-community/react-native-screen-chrome';
import { isDefined } from '@rnw-community/shared';

import { FLOATING_TAB_BAR_HEIGHT, FLOATING_TAB_BAR_MARGIN } from '../../../@generic/constant/floating-tab-bar.constant';
import { useCollapsibleChromeScroll } from '../../../@generic/hook/use-collapsible-chrome-scroll.hook';
import { useScreenChromeStickyList } from '../../../@generic/hook/use-screen-chrome-sticky-list.hook';
import { decimalPlacesAtom, defaultInstrumentIdAtom } from '../../../settings/constants/settings-atoms.constant';
import { COLLAPSIBLE_NET_WORTH_HEADER_SCROLL_SPACER_MIN_ACCOUNT_COUNT } from '../../constant/collapsible-net-worth-header-scroll-spacer.constant';
import { HomeAccountBalanceInterface } from '../../interface/home-account-balance.interface';
import { HomeHoldingReturnsInterface } from '../../interface/home-holding-returns.interface';
import { HomeSectionInterface } from '../../interface/home-section.interface';
import { isHomeHolding } from '../../type-guard/is-home-holding.type-guard';
import { isInstitutionGroup } from '../../type-guard/is-institution-group.type-guard';
import { CollapsibleNetWorthHeaderScrollSpacer } from '../collapsible-net-worth-header-scroll-spacer/collapsible-net-worth-header-scroll-spacer';
import { HomeEmptyState } from '../home-empty-state/home-empty-state';
import { HomeSectionFooter } from '../home-section-footer/home-section-footer';
import { HomeSectionHeader } from '../home-section-header/home-section-header';
import { HomeSectionRow } from '../home-section-row/home-section-row';

import type { ReactElement } from 'react';
import type { SectionListProps, SectionListRenderItem } from 'react-native';

const AnimatedSectionList = Animated.createAnimatedComponent(SectionList<HomeSectionInterface['data'][number], HomeSectionInterface>);
const LIST_HORIZONTAL_PADDING = 16;
const ESTIMATED_ITEM_SIZE = 64;
const renderSectionFooter: SectionListProps<HomeSectionInterface['data'][number], HomeSectionInterface>['renderSectionFooter'] = ({
    section
}) => <HomeSectionFooter section={section} />;

const keyExtractor = (item: HomeSectionInterface['data'][number]): string => {
    if (isInstitutionGroup(item)) {
        return `institution-${item.integrationId}`;
    }

    return isHomeHolding(item) ? `holding-${item.instrument.id}` : String(item.id);
};

const buildStickyHeaderIndices = (sections: readonly HomeSectionInterface[]): number[] => {
    const indices: number[] = [];
    let offset = 0;

    for (const section of sections) {
        indices.push(offset);
        offset += section.data.length + 2;
    }

    return indices;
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
    const { handleListRef, onMetricsChange, publish, stickyHeaderConfig } = useScreenChromeStickyList(
        {
            indices: buildStickyHeaderIndices(sections),
            horizontalInset: LIST_HORIZONTAL_PADDING,
            contentKey: sections,
            extraContentKey: holdingReturns,
            renderHeader: position => {
                const section = sections.at(position);

                return isDefined(section) ? <HomeSectionHeader section={section} holdingReturns={holdingReturns} /> : null;
            }
        },
        config.headerHeight - collapsedHeaderHeight,
        collapsedHeaderHeight
    );
    const renderSectionHeader: SectionListProps<HomeSectionInterface['data'][number], HomeSectionInterface>['renderSectionHeader'] = ({
        section
    }) => <HomeSectionHeader section={section} holdingReturns={holdingReturns} />;
    const renderItem: SectionListRenderItem<HomeSectionInterface['data'][number], HomeSectionInterface> = ({ item, index, section }) => (
        <HomeSectionRow
            item={item}
            index={index}
            section={section}
            balancesByAccountId={balancesByAccountId}
            holdingReturns={holdingReturns}
        />
    );

    const extraData = { balancesByAccountId, holdingReturns };

    return (
        <AnimatedSectionList
            key={`${defaultInstrumentId}-${decimalPlaces}`}
            sections={sections}
            renderSectionHeader={renderSectionHeader}
            renderItem={renderItem}
            renderSectionFooter={renderSectionFooter}
            keyExtractor={keyExtractor}
            estimatedItemSize={ESTIMATED_ITEM_SIZE}
            extraData={extraData}
            refScrollView={refScrollView}
            ref={handleListRef}
            onMetricsChange={onMetricsChange}
            onItemSizeChanged={publish}
            onViewableItemsChanged={publish}
            stickyHeaderConfig={stickyHeaderConfig}
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled
            recycleItems
            ListHeaderComponent={listHeaderComponent}
            ListFooterComponent={listFooterComponent}
            ListEmptyComponent={listEmptyComponent}
            {...scrollProps}
            onScroll={onScroll}
            style={listStyle}
        />
    );
};
