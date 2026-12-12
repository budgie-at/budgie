import { TransactionFilterInterface, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Suspense } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { EntranceReveal } from '../../../@generic/component/entrance-reveal/entrance-reveal';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { AnalyticsTabType } from '../../../@generic/type/analytics-tab.type';
import { AnalyticsPageSelector } from '../../../app/(tabs)/analytics-page.selector';
import { LazyRunwayContent } from '../../../runway/component/lazy-runway-content/lazy-runway-content';
import { AnalyticsHistoryBoundary } from '../../../sync/component/analytics-history-boundary/analytics-history-boundary';
import { useHasIncomeOrExpenseQuery } from '../../query/use-has-income-or-expense.query';
import { checkIfFiltersSelected } from '../../utils/check-if-filters-selected.util';
import { StatisticsActivityPanels } from '../statistics-activity-panels/statistics-activity-panels';
import { StatisticsEmptyLedger } from '../statistics-empty-ledger/statistics-empty-ledger';
import { StatisticsFiltersMenu } from '../statistics-filters-menu/statistics-filters-menu';
import { StatisticsPeriodControl } from '../statistics-period-control/statistics-period-control';
import { TransactionFilters } from '../transaction-filters/transaction-filters';

import type { DateRangeInterface } from '@budgie/contracts';
import type { Dispatch, SetStateAction } from 'react';

interface Props {
    readonly activeTab: AnalyticsTabType;
    readonly filters: TransactionFilterInterface;
    readonly onChangeFilters: Dispatch<SetStateAction<TransactionFilterInterface>>;
}

export const StatisticsContent = ({ activeTab, filters, onChangeFilters: setFilters }: Props) => {
    const { t } = useLingui();
    const isAccessibilityTextSize = useIsAccessibilityTextSize();

    const openAccountFilter = useOpenModal('/transaction-account-filter');
    const { hasIncomeOrExpense, isLoading: isHistoryLoading } = useHasIncomeOrExpenseQuery();

    const handleChooseAccounts = () => {
        openAccountFilter({ value: filters.accountIds }, result => {
            if (isDefined(result)) {
                setFilters(current => ({ ...current, accountIds: result.value }));
            }
        });
    };

    const handleChangeDate = (date: DateRangeInterface | null) => void setFilters(current => ({ ...current, date }));

    const hasNonDateFilters = checkIfFiltersSelected(null, { ...filters, date: null });

    if (activeTab === 'runway') {
        return (
            <Suspense fallback={null}>
                <LazyRunwayContent />
            </Suspense>
        );
    }

    if (!isHistoryLoading && !hasIncomeOrExpense) {
        const emptyTestID = activeTab === 'tags' ? AnalyticsPageSelector.TagsEmptyState : AnalyticsPageSelector.CategoriesEmptyState;

        return <StatisticsEmptyLedger testID={emptyTestID} />;
    }

    return (
        <View className="gap-y-xl">
            <EntranceReveal step={0} className="gap-y-md">
                <StatisticsPeriodControl value={filters.date} onChange={handleChangeDate} />

                {isAccessibilityTextSize ? (
                    <StatisticsFiltersMenu filters={filters} onChange={setFilters} />
                ) : (
                    <TransactionFilters
                        scopeAccountIds={null}
                        filters={filters}
                        onChange={setFilters}
                        showTypeFilter={false}
                        showDateFilter={false}
                        isClearAllVisible={hasNonDateFilters}
                    />
                )}
            </EntranceReveal>

            <AnalyticsHistoryBoundary
                accountIds={filters.accountIds}
                description={t`We’re still importing transaction history. Wait for these accounts to finish, or select only accounts whose history is ready.`}
                action={
                    <Button
                        content={t`Choose accounts`}
                        leftIcon={UserIconNameEnum.Wallet}
                        onPress={handleChooseAccounts}
                        variant="primary"
                    />
                }
            >
                <StatisticsActivityPanels activeTab={activeTab} filters={filters} />
            </AnalyticsHistoryBoundary>
        </View>
    );
};
