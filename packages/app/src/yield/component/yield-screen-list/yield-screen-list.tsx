import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SCREEN_CHROME_HEADER_LAYOUT_METRICS, getScreenChromeHeaderMetrics } from '@rnw-community/react-native-screen-chrome';

import { CollapsibleChromeLegendList } from '../../../@generic/component/collapsible-chrome-legend-list/collapsible-chrome-legend-list';
import { CollapsibleChromePinnedBar } from '../../../@generic/component/collapsible-chrome-pinned-bar/collapsible-chrome-pinned-bar';
import { CollapsibleChromeCollapseDistanceContext } from '../../../@generic/context/collapsible-chrome-collapse-distance.context';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { getCollapsibleChromePinDistance } from '../../../@generic/utils/get-collapsible-chrome-pin-distance.util';
import { YieldPayoutsScrollContext } from '../../context/yield-payouts-scroll.context';
import { YieldListItemKindEnum } from '../../enum/yield-list-item-kind.enum';
import { useYieldCollapsedListItems } from '../../hook/use-yield-collapsed-list-items.hook';
import { YieldBreakdown } from '../yield-breakdown/yield-breakdown';
import { YieldChartCard } from '../yield-chart-card/yield-chart-card';
import { YieldHero } from '../yield-hero/yield-hero';
import { YieldMonthHeader } from '../yield-month-header/yield-month-header';
import { YieldOlderPayoutsRow } from '../yield-older-payouts-row/yield-older-payouts-row';
import { YieldPayoutRow } from '../yield-payout-row/yield-payout-row';
import { YieldPositionRow } from '../yield-position-row/yield-position-row';
import { YieldRangeControl } from '../yield-range-control/yield-range-control';
import { YieldSectionHeader } from '../yield-section-header/yield-section-header';
import { YieldShowMoreRow } from '../yield-show-more-row/yield-show-more-row';
import { YieldSkeletonRow } from '../yield-skeleton-row/yield-skeleton-row';
import { YieldTruncatedPayoutsRow } from '../yield-truncated-payouts-row/yield-truncated-payouts-row';

import type { YieldListItemType } from '../../type/yield-list-item.type';
import type { LegendListRef } from '@legendapp/list/react-native';
import type { LayoutChangeEvent } from 'react-native';

const keyExtractor = (item: YieldListItemType) => item.id;

const getItemType = (item: YieldListItemType) => item.kind;

const ESTIMATED_ITEM_SIZE = 56;
const LIST_BOTTOM_CLEARANCE = 16;

const PINNED_HAIRLINE = <View className="h-hairline bg-surface-separator" />;

export const YieldScreenList = () => {
    const { items, expandUnassigned } = useYieldCollapsedListItems();
    const [rangeY, setRangeY] = useState(0);
    const [pinnedHeight, setPinnedHeight] = useState(0);
    const listRef = useRef<LegendListRef>(null);
    const { top, bottom } = useSafeAreaInsets();
    const isReducedMotion = useReducedMotion();
    const isAccessibilityText = useIsAccessibilityTextSize();

    const renderItem = ({ item }: { item: YieldListItemType }) => {
        switch (item.kind) {
            case YieldListItemKindEnum.SECTION:
                return <YieldSectionHeader section={item.section} hasTax={item.hasTax} />;
            case YieldListItemKindEnum.MONTH:
                return <YieldMonthHeader month={item.month} total={item.total} />;
            case YieldListItemKindEnum.POSITION:
                return <YieldPositionRow position={item.position} rangeCaption={item.rangeCaption} rowPosition={item.rowPosition} />;
            case YieldListItemKindEnum.PAYOUT:
                return (
                    <YieldPayoutRow
                        transaction={item.transaction}
                        tax={item.tax}
                        siblings={item.siblings}
                        isUnassigned={item.isUnassigned}
                        dateFormat={item.dateFormat}
                        rowPosition={item.position}
                    />
                );
            case YieldListItemKindEnum.MORE:
                return <YieldShowMoreRow count={item.count} position={item.position} onPress={expandUnassigned} />;
            case YieldListItemKindEnum.OLDER:
                return <YieldOlderPayoutsRow />;
            case YieldListItemKindEnum.TRUNCATED:
                return <YieldTruncatedPayoutsRow count={item.count} />;
            case YieldListItemKindEnum.SKELETON:
            default:
                return <YieldSkeletonRow rowPosition={item.position} />;
        }
    };

    const handlePayoutsScroll = () => {
        if (!items.some(item => item.kind === YieldListItemKindEnum.PAYOUT)) {
            return;
        }

        void listRef.current?.scrollToIndex({
            index: 0,
            viewPosition: 0,
            viewOffset: getScreenChromeHeaderMetrics(SCREEN_CHROME_HEADER_LAYOUT_METRICS.slotSize, top) + pinnedHeight,
            animated: !isReducedMotion
        });
    };

    const handleRangeLayout = (event: LayoutChangeEvent) => void setRangeY(event.nativeEvent.layout.y);

    const listHeaderClassName = isAccessibilityText ? 'pt-[16px]' : '';
    const spacerStyle = { height: pinnedHeight };
    const contentContainerStyle = { paddingBottom: bottom + LIST_BOTTOM_CLEARANCE };
    const listHeader = (
        <View className={listHeaderClassName}>
            <View style={spacerStyle} onLayout={handleRangeLayout} />
            <View className="gap-y-[24px] pt-md">
                <YieldHero />
                <YieldChartCard />
                <YieldBreakdown />
            </View>
        </View>
    );

    return (
        <>
            <YieldPayoutsScrollContext value={handlePayoutsScroll}>
                <CollapsibleChromeCollapseDistanceContext value={getCollapsibleChromePinDistance(rangeY, top)}>
                    <CollapsibleChromeLegendList
                        ref={listRef}
                        data={items}
                        renderItem={renderItem}
                        keyExtractor={keyExtractor}
                        getItemType={getItemType}
                        estimatedItemSize={ESTIMATED_ITEM_SIZE}
                        contentContainerStyle={contentContainerStyle}
                        ListHeaderComponent={listHeader}
                    />
                </CollapsibleChromeCollapseDistanceContext>
            </YieldPayoutsScrollContext>

            <CollapsibleChromePinnedBar anchorY={rangeY} onHeightChange={setPinnedHeight} pinnedFooter={PINNED_HAIRLINE}>
                <YieldRangeControl />
            </CollapsibleChromePinnedBar>
        </>
    );
};
