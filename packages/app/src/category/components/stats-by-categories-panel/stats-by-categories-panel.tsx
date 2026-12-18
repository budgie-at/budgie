import { TransactionFilterInterface, TransactionTypeEnum } from '@budgie/contracts';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { LayoutAnimationConfig } from 'react-native-reanimated';

import { isNotEmptyArray } from '@rnw-community/shared';

import { EntranceReveal } from '../../../@generic/component/entrance-reveal/entrance-reveal';
import { getChartSwatches } from '../../../@generic/utils/get-chart-swatches.util';
import { StatisticsShareBar } from '../../../transaction/components/statistics-share-bar/statistics-share-bar';
import { StatisticsSpendingHero } from '../../../transaction/components/statistics-spending-hero/statistics-spending-hero';
import { PassiveIncomeAnalyticsCard } from '../../../yield/component/passive-income-analytics-card/passive-income-analytics-card';
import { CategoryStatInterface } from '../../interface/category-stat.interface';
import { CategoriesFeatureIntro } from '../categories-feature-intro/categories-feature-intro';
import { StatsByCategories } from '../stats-by-categories/stats-by-categories';

interface Props {
    readonly filters: TransactionFilterInterface;
    readonly incomeByCategory: readonly CategoryStatInterface[];
    readonly expenseByCategory: readonly CategoryStatInterface[];
}

const SKIP_CATEGORY_ENTRANCE = Platform.OS === 'android';
const TOP_CONTRIBUTOR_COUNT = 3;
const NEUTRAL_SWATCH_CLASS_NAME = 'bg-secondary-foreground';
const OTHER_SWATCH_CLASS_NAME = 'bg-secondary-foreground/55';

export const StatsByCategoriesPanel = ({ filters, incomeByCategory, expenseByCategory }: Props) => {
    const { t } = useLingui();
    const [isSpendingExpanded, setIsSpendingExpanded] = useState(false);
    const [isIncomeExpanded, setIsIncomeExpanded] = useState(false);

    const handleShowAllSpending = () => void setIsSpendingExpanded(true);
    const handleToggleSpending = () => void setIsSpendingExpanded(current => !current);
    const handleToggleIncome = () => void setIsIncomeExpanded(current => !current);

    const swatches = getChartSwatches(expenseByCategory.map(stat => stat.category?.id ?? null));
    const segments = expenseByCategory.slice(0, TOP_CONTRIBUTOR_COUNT).map(({ category, amount }, index) => ({
        key: String(category?.id ?? 'uncategorized'),
        label: category?.title ?? t`Uncategorized`,
        amount,
        swatchClassName: swatches[index]?.fill ?? NEUTRAL_SWATCH_CLASS_NAME
    }));
    const otherStats = expenseByCategory.slice(TOP_CONTRIBUTOR_COUNT);
    const otherAmount = otherStats.reduce((sum, stat) => sum + stat.amount, 0);
    const other =
        otherAmount > 0
            ? {
                  key: 'other',
                  label: t({ message: plural(otherStats.length, { one: 'Other · # category', other: 'Other · # categories' }) }),
                  amount: otherAmount,
                  swatchClassName: OTHER_SWATCH_CLASS_NAME
              }
            : null;

    const hasIncomeStats = isNotEmptyArray(incomeByCategory);
    const hasExpenseStats = isNotEmptyArray(expenseByCategory);
    const footnote = t`Bars compare each category with the largest one.`;

    return (
        <View className="gap-y-6xl">
            <EntranceReveal step={1}>
                <StatisticsSpendingHero filters={filters}>
                    {hasExpenseStats ? <StatisticsShareBar segments={segments} other={other} onOtherPress={handleShowAllSpending} /> : null}
                </StatisticsSpendingHero>
            </EntranceReveal>

            <PassiveIncomeAnalyticsCard date={filters.date} />

            {hasExpenseStats ? (
                <LayoutAnimationConfig skipEntering={SKIP_CATEGORY_ENTRANCE}>
                    <EntranceReveal step={2}>
                        <StatsByCategories
                            title={t`Spending`}
                            footnote={footnote}
                            stats={expenseByCategory}
                            filters={filters}
                            type={TransactionTypeEnum.EXPENSE}
                            isExpanded={isSpendingExpanded}
                            onToggleExpanded={handleToggleSpending}
                        />
                    </EntranceReveal>
                </LayoutAnimationConfig>
            ) : null}

            {hasIncomeStats ? (
                <LayoutAnimationConfig skipEntering={SKIP_CATEGORY_ENTRANCE}>
                    <EntranceReveal step={3}>
                        <StatsByCategories
                            title={t`Income`}
                            {...(!hasExpenseStats && { footnote })}
                            stats={incomeByCategory}
                            filters={filters}
                            type={TransactionTypeEnum.INCOME}
                            isExpanded={isIncomeExpanded}
                            onToggleExpanded={handleToggleIncome}
                        />
                    </EntranceReveal>
                </LayoutAnimationConfig>
            ) : null}

            {hasIncomeStats || hasExpenseStats ? null : <CategoriesFeatureIntro />}
        </View>
    );
};
