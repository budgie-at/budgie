import { TransactionFilterInterface, TransactionTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { CollapsibleStatsSection } from '../../../@generic/component/collapsible-stats-section/collapsible-stats-section';
import { getChartSwatches } from '../../../@generic/utils/get-chart-swatches.util';
import { getShare } from '../../../@generic/utils/get-share.util';
import { CategoryStatInterface } from '../../interface/category-stat.interface';
import { CategoryStatisticsCard } from '../category-statistics-card/category-statistics-card';
import { CategoryStatisticsCardSelector } from '../category-statistics-card/category-statistics-card.selector';

interface Props {
    readonly title: string;
    readonly footnote?: string;
    readonly stats: readonly CategoryStatInterface[];
    readonly filters: TransactionFilterInterface;
    readonly type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE;
    readonly isExpanded: boolean;
    readonly onToggleExpanded: () => void;
}

export const StatsByCategories = ({ title, footnote, stats, filters, type, isExpanded, onToggleExpanded }: Props) => {
    const { t } = useLingui();

    const totalAmount = stats.reduce((sum, stat) => sum + stat.amount, 0);
    const maxAmount = Math.max(...stats.map(stat => stat.amount), 0);
    const swatches = getChartSwatches(stats.map(stat => stat.category?.id ?? null));
    const entries = stats.map((stat, index) => ({ ...stat, swatch: swatches[index] }));
    const uncategorizedEntry = entries.find(entry => !isDefined(entry.category));
    const categorizedEntries = entries.filter(entry => isDefined(entry.category));

    const renderItem = ({ category, amount, swatch }: (typeof entries)[number]) => (
        <CategoryStatisticsCard
            key={category?.id ?? 'uncategorized'}
            category={category ?? { id: 0, icon: UserIconNameEnum.CircleDashed, title: t`Uncategorized` }}
            amount={amount}
            share={getShare(amount, totalAmount)}
            ratio={getShare(amount, maxAmount)}
            swatch={swatch}
            filters={filters}
            type={type}
        />
    );
    const debtPaymentsNote =
        uncategorizedEntry?.hasDebtPayments === true
            ? t`Uncategorized includes payments on money you lent or borrowed. They need no category.`
            : null;
    const pinnedRow = isDefined(uncategorizedEntry) ? renderItem(uncategorizedEntry) : null;

    return (
        <CollapsibleStatsSection
            title={title}
            footnote={[footnote, debtPaymentsNote].filter(isNotEmptyString).join(' ')}
            items={categorizedEntries}
            renderItem={renderItem}
            pinnedRow={pinnedRow}
            isExpanded={isExpanded}
            toggleTestID={CategoryStatisticsCardSelector.Toggle(type)}
            onToggleExpanded={onToggleExpanded}
        />
    );
};
