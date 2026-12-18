import { Platform } from 'react-native';
import { LayoutAnimationConfig } from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { EntranceReveal } from '../../../@generic/component/entrance-reveal/entrance-reveal';
import { BudgetSelector } from '../../budget.selector';
import { useGetActiveBudgetWidgetQuery } from '../../query/use-get-active-budget-widget.query';
import { BudgetEmptyState } from '../budget-empty-state/budget-empty-state';
import { BudgetWidgetCard } from '../budget-widget-card/budget-widget-card';

const SKIP_WIDGET_ENTRANCE = Platform.OS === 'android';

export const BudgetWidgetContent = () => {
    const { data, isLoading, isError } = useGetActiveBudgetWidgetQuery();

    if (isLoading || isError) {
        return null;
    }

    const widget = isDefined(data) ? (
        <BudgetWidgetCard
            budget={data.budget}
            projection={data.projection}
            instrument={data.instrument}
            categoryTitlesById={data.categoryTitlesById}
        />
    ) : (
        <BudgetEmptyState testID={BudgetSelector.WidgetEmptyState} />
    );

    return (
        <LayoutAnimationConfig skipEntering={SKIP_WIDGET_ENTRANCE}>
            <EntranceReveal step={2}>{widget}</EntranceReveal>
        </LayoutAnimationConfig>
    );
};
