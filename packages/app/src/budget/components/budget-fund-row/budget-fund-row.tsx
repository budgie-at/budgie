import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useToday } from '../../../@generic/hook/use-today.hook';
import { isViewOnlyRow } from '../../../@generic/utils/is-view-only-row.util';
import { useGetCategoryByIdQuery } from '../../../category/query/use-get-category-by-id.query';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { BudgetSelector } from '../../budget.selector';
import { computeFundTimeFraction } from '../../utils/compute-fund-time-fraction.util';
import { formatBudgetFundDueDate } from '../../utils/format-budget-fund-due-date.util';
import { isFundBehind } from '../../utils/is-fund-behind.util';
import { BudgetFundRowStatus } from '../budget-fund-row-status/budget-fund-row-status';
import { BudgetLimitBar } from '../budget-limit-bar/budget-limit-bar';
import { BudgetListRow } from '../budget-list-row/budget-list-row';
import { BudgetNamedProgressRowHeader } from '../budget-named-progress-row-header/budget-named-progress-row-header';
import { BudgetRowChevron } from '../budget-row-chevron/budget-row-chevron';

import type { BudgetEntityInterface, BudgetSinkingFundEntityInterface } from '@budgie/contracts';

const MIN_TICK_FRACTION = 0.02;

interface Props {
    readonly fund: BudgetSinkingFundEntityInterface;
    readonly budget: BudgetEntityInterface;
    readonly currencySymbol: string;
}

export const BudgetFundRow = ({ fund, budget, currencySymbol }: Props) => {
    const { t } = useLingui();
    const today = useToday();
    const { formatMonthAndDay, formatDayAndMonthAndYear } = useFormatDate();
    const barTone = isFundBehind(fund, today) ? 'warning' : 'positive';
    const timeFraction = computeFundTimeFraction(fund, today);
    const isTickVisible = isPositiveNumber(fund.fundedAmount) && timeFraction > MIN_TICK_FRACTION;
    const dueDate = formatBudgetFundDueDate(fund.dueAt, today, formatMonthAndDay, formatDayAndMonthAndYear);
    const dueLabel = t`Due ${dueDate}`;
    const { category } = useGetCategoryByIdQuery(fund.categoryId);
    const icon = isDefined(category) ? category.icon : UserIconNameEnum.PiggyBank;

    const handlePress = () => {
        router.push({ pathname: '/budget/fund', params: { id: String(fund.id) } });
    };

    const isViewOnly = isViewOnlyRow(budget);
    const chevron = isViewOnly ? null : <BudgetRowChevron />;

    return (
        <BudgetListRow icon={icon} testID={BudgetSelector.DetailsFundRow(fund.id)} {...(!isViewOnly && { onPress: handlePress })}>
            <BudgetNamedProgressRowHeader
                name={fund.name}
                amount={fund.fundedAmount}
                limit={fund.targetAmount}
                currencySymbol={currencySymbol}
                trailing={chevron}
            />
            <BudgetLimitBar
                spent={fund.fundedAmount}
                limit={fund.targetAmount}
                tone={barTone}
                {...(isTickVisible && { elapsedFraction: timeFraction })}
            />
            <BudgetFundRowStatus fund={fund} budget={budget} dueLabel={dueLabel} currencySymbol={currencySymbol} />
        </BudgetListRow>
    );
};
