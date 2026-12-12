import { isDefined } from '@rnw-community/shared';

import { EntranceReveal } from '../../../@generic/component/entrance-reveal/entrance-reveal';
import { BudgetSelector } from '../../budget.selector';
import { useGetActiveBudgetWidgetQuery } from '../../query/use-get-active-budget-widget.query';
import { BudgetEmptyState } from '../budget-empty-state/budget-empty-state';
import { BudgetWidgetCard } from '../budget-widget-card/budget-widget-card';

export const BudgetWidgetContent = () => {
    const { data, isLoading, isError } = useGetActiveBudgetWidgetQuery();

    if (isLoading || isError) {
        return null;
    }

    if (!isDefined(data)) {
        return (
            <EntranceReveal step={2}>
                <BudgetEmptyState testID={BudgetSelector.WidgetEmptyState} />
            </EntranceReveal>
        );
    }

    return (
        <EntranceReveal step={2}>
            <BudgetWidgetCard
                budget={data.budget}
                projection={data.projection}
                instrument={data.instrument}
                categoryTitlesById={data.categoryTitlesById}
            />
        </EntranceReveal>
    );
};
