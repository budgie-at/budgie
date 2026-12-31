import { TransactionTypeEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { TransactionFilterPageHeaderModeEnum } from '../../enum/transaction-filter-page-header-mode.enum';
import { useGetUncategorizedTransactionsQuery } from '../../query/use-get-uncategorized-transactions.query';
import { buildUncategorizedFilters } from '../../utils/build-uncategorized-filters.util';
import { AnalyticsTransactionsPageContent } from '../analytics-transactions-page-content/analytics-transactions-page-content';
import { StatisticsDrillDownEmptyState } from '../statistics-drill-down-empty-state/statistics-drill-down-empty-state';

import type { AnalyticsTransactionsRouteParamsInterface } from '../../interface/analytics-transactions-route-params.interface';

export const UncategorizedAnalyticsTransactionsPage = (params: AnalyticsTransactionsRouteParamsInterface) => {
    const filters = buildUncategorizedFilters(params);
    const { sections, loadMore, isLoading } = useGetUncategorizedTransactionsQuery(filters);

    const selectedType = filters.types?.length === 1 ? filters.types[0] : params.type;
    const emptyType = selectedType === TransactionTypeEnum.INCOME ? TransactionTypeEnum.INCOME : TransactionTypeEnum.EXPENSE;
    const hasFiltersSelected = isNotEmptyArray(filters.accountIds) || isDefined(filters.amount);
    const headerProps = {
        mode: TransactionFilterPageHeaderModeEnum.MISSING_CATEGORIES,
        type: selectedType,
        types: filters.types,
        date: filters.date
    };

    return (
        <AnalyticsTransactionsPageContent
            headerProps={headerProps}
            sections={sections}
            emptyState={<StatisticsDrillDownEmptyState isLoading={isLoading} hasFiltersSelected={hasFiltersSelected} type={emptyType} />}
            onLoadMore={loadMore}
            accountIds={filters.accountIds}
        />
    );
};
