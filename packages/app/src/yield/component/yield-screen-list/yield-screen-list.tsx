import { use, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SCREEN_CHROME_HEADER_LAYOUT_METRICS, getScreenChromeHeaderMetrics } from '@rnw-community/react-native-screen-chrome';

import { CollapsibleChromeLegendList } from '../../../@generic/component/collapsible-chrome-legend-list/collapsible-chrome-legend-list';
import { CollapsibleChromePinnedBar } from '../../../@generic/component/collapsible-chrome-pinned-bar/collapsible-chrome-pinned-bar';
import { CollapsibleChromeCollapseDistanceContext } from '../../../@generic/context/collapsible-chrome-collapse-distance.context';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { getCollapsibleChromePinDistance } from '../../../@generic/utils/get-collapsible-chrome-pin-distance.util';
import { YieldPayoutsScrollContext } from '../../context/yield-payouts-scroll.context';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldCollapsedListItems } from '../../hook/use-yield-collapsed-list-items.hook';
import { useYieldListScroll } from '../../hook/use-yield-list-scroll.hook';
import { YieldBreakdown } from '../yield-breakdown/yield-breakdown';
import { YieldChartCard } from '../yield-chart-card/yield-chart-card';
import { YieldHero } from '../yield-hero/yield-hero';
import { YieldListItem } from '../yield-list-item/yield-list-item';
import { YieldRangeControl } from '../yield-range-control/yield-range-control';

import type { YieldListItemType } from '../../type/yield-list-item.type';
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
    const { top, bottom } = useSafeAreaInsets();
    const { screenKey } = use(YieldScreenContext);
    const isAccessibilityText = useIsAccessibilityTextSize();

    const { listRef, handlePayoutsScroll } = useYieldListScroll(
        items,
        screenKey.scopeId,
        getScreenChromeHeaderMetrics(SCREEN_CHROME_HEADER_LAYOUT_METRICS.slotSize, top) + pinnedHeight
    );

    const renderItem = ({ item }: { item: YieldListItemType }) => <YieldListItem item={item} onExpand={expandUnassigned} />;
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
