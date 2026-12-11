import { isDefined } from '@rnw-community/shared';

import { EntranceReveal } from '../../../@generic/component/entrance-reveal/entrance-reveal';
import { BudgetSelector } from '../../budget.selector';
import { useGetActiveBudgetQuery } from '../../query/use-get-active-budget.query';
import { BudgetEmptyState } from '../budget-empty-state/budget-empty-state';
import { BudgetWidgetCard } from '../budget-widget-card/budget-widget-card';

export const BudgetWidgetContent = () => {
    const { budget, isLoading } = useGetActiveBudgetQuery();

    if (isLoading) {
        return null;
    }

    if (!isDefined(budget)) {
        return (
            <EntranceReveal step={2}>
                <BudgetEmptyState testID={BudgetSelector.WidgetEmptyState} />
            </EntranceReveal>
        );
    }

    return (
        <EntranceReveal step={2}>
            <BudgetWidgetCard budget={budget} />
        </EntranceReveal>
    );
};
