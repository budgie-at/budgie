import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { Card } from '../../../@generic/component/card/card';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { BudgetSelector } from '../../budget.selector';
import { BUDGET_PERIOD_TITLE_LABEL } from '../../constant/budget-period-title-label.constant';
import { formatBudgetPeriodLabel } from '../../utils/format-budget-period-label.util';
import { resolveBudgetDisplayStatus } from '../../utils/resolve-budget-display-status.util';
import { BudgetPaceTrack } from '../budget-pace-track/budget-pace-track';
import { BudgetWidgetCategoryList } from '../budget-widget-category-list/budget-widget-category-list';
import { BudgetWidgetFooterRow } from '../budget-widget-footer-row/budget-widget-footer-row';
import { BudgetWidgetHeadline } from '../budget-widget-headline/budget-widget-headline';

import type { BudgetProjectionInterface } from '@budgie/budget';
import type { BudgetEntityInterface, InstrumentEntityInterface } from '@budgie/contracts';

interface Props {
    readonly budget: BudgetEntityInterface;
    readonly projection: BudgetProjectionInterface;
    readonly instrument: InstrumentEntityInterface | null;
    readonly categoryTitlesById: Readonly<Record<number, string>>;
}

export const BudgetWidgetCard = ({ budget, projection, instrument, categoryTitlesById }: Props) => {
    const { t } = useLingui();
    const { formatMonthAndDay } = useFormatDate();
    const isStacked = useIsLargeTextSize();
    const currencySymbol = isDefined(instrument) ? instrument.symbol : '';
    const displayStatus = resolveBudgetDisplayStatus(projection, budget.limitSource);
    const categoryLimits = projection.categories.map(category => ({
        categoryId: category.categoryId,
        limitAmount: category.limit,
        carriedAmount: 0
    }));
    const spentByCategory = projection.categories.map(category => ({
        categoryId: category.categoryId,
        spent: category.spent
    }));

    const headerClassName = isStacked ? 'gap-y-xxs' : 'flex-row items-center justify-between';

    const handleNavigate = () => void router.push('/budget');

    return (
        <Card testID={BudgetSelector.WidgetCard} variant="ghost" size="md" onPress={handleNavigate} className="gap-y-md">
            <View className={headerClassName}>
                <Text className="text-primary font-medium text-sm">{t(BUDGET_PERIOD_TITLE_LABEL[budget.period])}</Text>
                <Text className="text-secondary-foreground text-xs">{formatBudgetPeriodLabel(budget, formatMonthAndDay)}</Text>
            </View>

            <View className="gap-y-md">
                <BudgetWidgetHeadline scope={projection.overall} displayStatus={displayStatus} currencySymbol={currencySymbol} />

                <BudgetPaceTrack scope={projection.overall} tone={displayStatus.tone} />

                <BudgetWidgetFooterRow projection={projection} currencySymbol={currencySymbol} />

                <BudgetWidgetCategoryList
                    categoryLimits={categoryLimits}
                    spentByCategory={spentByCategory}
                    categoryTitlesById={categoryTitlesById}
                />
            </View>
        </Card>
    );
};
