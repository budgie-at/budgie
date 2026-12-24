import { logAndContinue } from '@budgie/contracts';
import { AnimatedLegendList } from '@legendapp/list/reanimated';
import { ReactElement, ReactNode } from 'react';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCollapsibleHeaderScroll } from '@rnw-community/react-native-collapsible-header';
import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import {
    LEGEND_LIST_CONTENT_GAP,
    LEGEND_LIST_HEADER_HEIGHT,
    LEGEND_LIST_STYLE,
    legendListKeyExtractor
} from '../../constant/legend-list.constant';
import { STACKED_TITLE_CONTENT_INSET_TOP } from '../../constant/stacked-title-chrome-config.constant';
import { useSearchInputBottom } from '../../hook/use-search-input-bottom.hook';
import { useStickyDefinedValue } from '../../hook/use-sticky-defined-value.hook';
import { IdInterface } from '../../interface/id.interface';
import { appRuntime } from '../../runtime/app.runtime';
import { DeletableRow } from '../deletable-row/deletable-row';
import { LoadingContent } from '../loading-content/loading-content';
import { SEARCH_LIST_BOTTOM_CLEARANCE } from '../searchable-page/searchable-page.constant';

import type { LegendListSizingInterface } from '../../interface/legend-list-sizing.interface';
import type { SearchablePageListDeletionInterface } from '../../interface/searchable-page-list-deletion.interface';

interface Props<T extends IdInterface> {
    readonly data: T[] | null;
    readonly emptyState: ReactNode;
    readonly renderCard: (item: T, index: number, isLast: boolean) => ReactNode;
    readonly deletion?: SearchablePageListDeletionInterface<T>;
    readonly listHeader?: ReactElement | null;
    readonly listFooter?: ReactElement | null;
    readonly sizing?: LegendListSizingInterface<T>;
    readonly extraData?: unknown;
}

const MAINTAIN_VISIBLE_CONTENT_POSITION = { data: false, size: true };
const SETTLED_LIST_PROPS = { style: LEGEND_LIST_STYLE, accessibilityState: { busy: false } };
const PENDING_LIST_PROPS = { style: { ...LEGEND_LIST_STYLE, opacity: 0.5 }, accessibilityState: { busy: true } };

export const SearchablePageList = <T extends IdInterface>({
    data,
    emptyState,
    renderCard,
    deletion,
    listHeader: customListHeader,
    listFooter,
    sizing,
    extraData
}: Props<T>) => {
    const { scrollY } = useCollapsibleHeaderScroll();
    const insets = useSafeAreaInsets();
    const items = useStickyDefinedValue(data);
    const paddingTop = insets.top + STACKED_TITLE_CONTENT_INSET_TOP;
    const paddingBottom = useSearchInputBottom() + SEARCH_LIST_BOTTOM_CLEARANCE;

    if (!isNotEmptyArray(items)) {
        const emptyStateContainerStyle = { paddingTop, paddingBottom };

        return (
            <KeyboardAwareScrollView
                contentContainerStyle={emptyStateContainerStyle}
                bottomOffset={SEARCH_LIST_BOTTOM_CLEARANCE}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <LoadingContent isLoading={!isDefined(data)}>{emptyState}</LoadingContent>
            </KeyboardAwareScrollView>
        );
    }

    const contentContainerStyle = { gap: sizing?.gap ?? LEGEND_LIST_CONTENT_GAP, paddingTop, paddingBottom };

    const handleDeleteItem = (id: number) => {
        if (!isDefined(deletion)) {
            return;
        }

        appRuntime.runFork(logAndContinue(deletion.onDelete(id)));
    };

    const renderItem = ({ item, index }: { item: T; index: number }) => {
        const card = renderCard(item, index, index === items.length - 1);
        if (!isDefined(deletion)) {
            return card;
        }

        const confirmation = deletion.getConfirmation?.(item);

        return (
            <DeletableRow id={item.id} onDelete={handleDeleteItem} {...(isDefined(confirmation) && { confirmation })}>
                {card}
            </DeletableRow>
        );
    };

    const sharedValues = { scrollOffset: scrollY };
    const pendingProps = isDefined(data) ? SETTLED_LIST_PROPS : PENDING_LIST_PROPS;

    return (
        <AnimatedLegendList
            {...pendingProps}
            data={items}
            contentContainerStyle={contentContainerStyle}
            ListHeaderComponent={customListHeader}
            estimatedHeaderSize={LEGEND_LIST_HEADER_HEIGHT}
            renderItem={renderItem}
            extraData={extraData}
            keyExtractor={legendListKeyExtractor}
            estimatedItemSize={sizing?.estimatedItemSize}
            getItemType={sizing?.getItemType}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={listFooter}
            sharedValues={sharedValues}
            recycleItems
            maintainVisibleContentPosition={MAINTAIN_VISIBLE_CONTENT_POSITION}
            showsVerticalScrollIndicator={false}
        />
    );
};
