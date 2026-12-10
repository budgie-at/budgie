import { CategoryEntityInterface, UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { CollapsibleChromeLegendList } from '../../../@generic/component/collapsible-chrome-legend-list/collapsible-chrome-legend-list';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { MenuSpacer } from '../../../@generic/component/menu-spacer/menu-spacer';
import { SearchablePageEmptyState } from '../../../@generic/component/searchable-page-empty-state/searchable-page-empty-state';
import { SearchablePageErrorState } from '../../../@generic/component/searchable-page-error-state/searchable-page-error-state';
import { LEGEND_LIST_STYLE } from '../../../@generic/constant/legend-list.constant';
import { CategoryIconFixRow } from '../category-icon-fix-row/category-icon-fix-row';

interface Props {
    readonly categories: readonly CategoryEntityInterface[];
    readonly isRead: boolean;
    readonly isFailure: boolean;
    readonly isAllFixed: boolean;
    readonly onRetry: () => void;
    readonly testID?: string;
}

const ESTIMATED_ROW_HEIGHT = 200;

const keyExtractor = (category: CategoryEntityInterface) => category.id.toString();

export const CategoryIconsList = ({ categories, isRead, isFailure, isAllFixed, onRetry, testID }: Props) => {
    const { t } = useLingui();
    const primaryForeground = useCSSVariable('--color-primary');
    const suggestionVariables = useMemo(
        () => ({ ...(isDefined(primaryForeground) && { '--color-secondary-foreground': primaryForeground }) }),
        [primaryForeground]
    );
    const renderCategoryRow = ({ item }: { item: CategoryEntityInterface }) => (
        <View className="pb-7xl">
            <CategoryIconFixRow key={item.id} category={item} suggestionVariables={suggestionVariables} />
        </View>
    );
    const hasCategories = isNotEmptyArray(categories);
    const doneState = isAllFixed ? null : (
        <LoadingContent isLoading={!isRead}>
            <SearchablePageEmptyState
                icon={UserIconNameEnum.Sparkles}
                title={t`All categories have icons`}
                description={t`New categories get an icon from their name automatically.`}
            />
        </LoadingContent>
    );
    const fallback = isFailure ? <SearchablePageErrorState onRetry={onRetry} /> : doneState;
    const listHeader = hasCategories ? (
        <Text className="px-[16px] pb-7xl text-[13px] leading-[18px] text-secondary-foreground">
            <Trans>Tap a suggestion to use it for that category.</Trans>
        </Text>
    ) : null;
    const listFooter = hasCategories ? <MenuSpacer /> : null;

    return (
        <CollapsibleChromeLegendList
            style={LEGEND_LIST_STYLE}
            data={categories}
            keyExtractor={keyExtractor}
            renderItem={renderCategoryRow}
            extraData={suggestionVariables}
            estimatedItemSize={ESTIMATED_ROW_HEIGHT}
            ListHeaderComponent={listHeader}
            ListEmptyComponent={fallback}
            ListFooterComponent={listFooter}
            testID={testID}
        />
    );
};
