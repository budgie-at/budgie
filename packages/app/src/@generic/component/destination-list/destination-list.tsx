import { ScrollView, View } from 'react-native';

import { EmptyFn, isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { IS_VIEW_COLLAPSABLE } from '../../constant/is-view-collapsable.constant';
import { useSheetBottomInset } from '../../hook/use-sheet-bottom-inset.hook';
import { useStickyDefinedValue } from '../../hook/use-sticky-defined-value.hook';
import { cn } from '../../utils/cn.util';
import { GroupedListItem } from '../grouped-list-item/grouped-list-item';
import { GroupedListSectionTitle } from '../grouped-list-section-title/grouped-list-section-title';
import { LoadingContent } from '../loading-content/loading-content';
import { SearchablePageErrorState } from '../searchable-page-error-state/searchable-page-error-state';
import { SelectorList } from '../selector-list/selector-list';
import { UsageFailureRow } from '../usage-failure-row/usage-failure-row';

import type { DestinationListRowInterface } from '../../interface/destination-list-row.interface';
import type { DestinationSectionInterface } from '../../interface/destination-section.interface';
import type { IdInterface } from '../../interface/id.interface';
import type { ReactNode } from 'react';

interface Props<T extends IdInterface> {
    readonly sections: readonly DestinationSectionInterface<T>[] | null;
    readonly isFailure: boolean;
    readonly onRetry: EmptyFn;
    readonly isUsageFailure: boolean;
    readonly onRetryUsage: EmptyFn;
    readonly emptyState: ReactNode;
    readonly renderRow: (item: T) => ReactNode;
    readonly extraData?: unknown;
}

const ESTIMATED_ROW_HEIGHT = 64;
const LIST_TOP_PADDING = 16;
const LIST_CONTENT_STYLE = { paddingTop: LIST_TOP_PADDING, paddingHorizontal: 0 };

const keyExtractor = <T extends IdInterface>({ item }: DestinationListRowInterface<T>) => item.id.toString();
const getItemType = <T extends IdInterface>(row: DestinationListRowInterface<T>) => (isDefined(row.sectionTitle) ? 'section-row' : 'row');

export const DestinationList = <T extends IdInterface>({
    sections,
    isFailure,
    onRetry,
    isUsageFailure,
    onRetryUsage,
    emptyState,
    renderRow,
    extraData
}: Props<T>) => {
    const bottomInset = useSheetBottomInset();
    const stickySections = useStickyDefinedValue(sections);
    const isPending = !isDefined(sections);
    const rows = (stickySections ?? []).flatMap(({ title, data }) =>
        data.map((item, index) => ({
            item,
            sectionTitle: index === 0 ? title : null,
            isFirst: index === 0,
            isLast: index === data.length - 1
        }))
    );
    const contentContainerStyle = { paddingTop: LIST_TOP_PADDING, paddingBottom: bottomInset };
    const accessibilityState = { busy: isPending };
    const header = isUsageFailure ? <UsageFailureRow onRetry={onRetryUsage} /> : null;

    if (isFailure || !isNotEmptyArray(rows)) {
        return (
            <ScrollView className="flex-1 px-3xl" contentContainerStyle={contentContainerStyle} keyboardShouldPersistTaps="handled">
                {isFailure ? (
                    <SearchablePageErrorState onRetry={onRetry} />
                ) : (
                    <>
                        {header}
                        <LoadingContent isLoading={isPending}>{emptyState}</LoadingContent>
                    </>
                )}
            </ScrollView>
        );
    }

    const renderItem = ({ item: row, index }: { item: DestinationListRowInterface<T>; index: number }) => (
        <View className={cn(isDefined(row.sectionTitle) && index > 0 && 'pt-3xl')}>
            {isDefined(row.sectionTitle) ? <GroupedListSectionTitle title={row.sectionTitle} /> : null}
            <GroupedListItem isFirst={row.isFirst} isLast={row.isLast}>
                {renderRow(row.item)}
            </GroupedListItem>
        </View>
    );

    const listOptions = {
        getItemType,
        extraData,
        estimatedItemSize: ESTIMATED_ROW_HEIGHT,
        ListHeaderComponent: header,
        contentContainerStyle: LIST_CONTENT_STYLE
    };

    return (
        <View
            collapsable={IS_VIEW_COLLAPSABLE}
            className={cn('flex-1 px-3xl', isPending && 'opacity-50')}
            accessibilityState={accessibilityState}
        >
            <SelectorList data={rows} keyExtractor={keyExtractor} renderItem={renderItem} options={listOptions} />
        </View>
    );
};
