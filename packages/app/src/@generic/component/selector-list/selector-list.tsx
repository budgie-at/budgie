import { AnimatedLegendList } from '@legendapp/list/reanimated';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { isPositiveNumber } from '@rnw-community/shared';

import { LEGEND_LIST_STYLE } from '../../constant/legend-list.constant';
import { useSheetBottomInset } from '../../hook/use-sheet-bottom-inset.hook';
import { LoadingContent } from '../loading-content/loading-content';
import { SelectorScrollEdge } from '../selector-scroll-edge/selector-scroll-edge';

import type { LegendListRef } from '@legendapp/list/react-native';
import type { AnimatedLegendListProps } from '@legendapp/list/reanimated';
import type { ReactNode, Ref } from 'react';

interface Props<Item> {
    readonly data: AnimatedLegendListProps<Item>['data'];
    readonly renderItem: AnimatedLegendListProps<Item>['renderItem'];
    readonly keyExtractor: AnimatedLegendListProps<Item>['keyExtractor'];
    readonly options: Omit<
        AnimatedLegendListProps<Item>,
        | 'data'
        | 'renderItem'
        | 'keyExtractor'
        | 'extraData'
        | 'style'
        | 'keyboardDismissMode'
        | 'keyboardShouldPersistTaps'
        | 'onScroll'
        | 'scrollEventThrottle'
        | 'initialScrollIndex'
        | 'sharedValues'
    > & {
        readonly extraData?: unknown;
    };
    readonly listRef?: Ref<LegendListRef>;
    readonly children?: ReactNode;
    readonly isLoading?: boolean;
    readonly selectedIndex?: number;
}

const MAINTAIN_VISIBLE_CONTENT_POSITION = { data: false, size: true };
const DEFAULT_ESTIMATED_ITEM_SIZE = 60;
const MAX_FONT_SCALE = 2;
const SELECTED_INDEX_SCROLL_LEAD = 2;
const HORIZONTAL_PADDING = 16;

export const SelectorList = <Item,>({
    data,
    renderItem,
    keyExtractor,
    options,
    listRef,
    children,
    isLoading = false,
    selectedIndex = 0
}: Props<Item>) => {
    const { fontScale } = useWindowDimensions();
    const scrollOffset = useSharedValue(0);
    const columns = options.numColumns ?? 1;
    const initialScrollIndex = Math.max(0, Math.floor(selectedIndex / columns) - SELECTED_INDEX_SCROLL_LEAD) * columns;
    const estimatedItemSize = options.estimatedItemSize ?? DEFAULT_ESTIMATED_ITEM_SIZE * Math.min(fontScale, MAX_FONT_SCALE);
    const sharedValues = { scrollOffset };
    const contentStyle = { paddingHorizontal: HORIZONTAL_PADDING, paddingBottom: useSheetBottomInset(), flexGrow: 1 };
    const { contentContainerStyle, extraData, maintainVisibleContentPosition, recycleItems, showsVerticalScrollIndicator, ...restOptions } =
        options;

    return (
        <LoadingContent isLoading={isLoading} containerClassName="flex-1" className="flex-1">
            <AnimatedLegendList
                {...restOptions}
                {...(isPositiveNumber(initialScrollIndex) && { initialScrollIndex })}
                estimatedItemSize={estimatedItemSize}
                contentContainerStyle={StyleSheet.flatten([contentStyle, contentContainerStyle])}
                ref={listRef}
                data={data}
                renderItem={renderItem}
                keyExtractor={keyExtractor}
                extraData={extraData}
                maintainVisibleContentPosition={maintainVisibleContentPosition ?? MAINTAIN_VISIBLE_CONTENT_POSITION}
                recycleItems={recycleItems ?? true}
                showsVerticalScrollIndicator={showsVerticalScrollIndicator ?? false}
                style={LEGEND_LIST_STYLE}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                sharedValues={sharedValues}
            />
            <SelectorScrollEdge scrollOffset={scrollOffset} />
            {children}
        </LoadingContent>
    );
};
