import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';

import { StatsSectionToggleRow } from '../stats-section-toggle-row/stats-section-toggle-row';
import { StatsSection } from '../stats-section/stats-section';

import type { ReactNode } from 'react';

interface Props<T> {
    readonly title: string;
    readonly footnote?: string;
    readonly items: readonly T[];
    readonly renderItem: (item: T, index: number) => ReactNode;
    readonly pinnedRow: ReactNode;
    readonly isExpanded: boolean;
    readonly toggleTestID: string;
    readonly onToggleExpanded: () => void;
}

const COLLAPSED_ROW_COUNT = 8;

export const CollapsibleStatsSection = <T,>({
    title,
    footnote,
    items,
    renderItem,
    pinnedRow,
    isExpanded,
    toggleTestID,
    onToggleExpanded
}: Props<T>) => {
    const { t } = useLingui();

    const hiddenCount = items.length - COLLAPSED_ROW_COUNT;
    const visibleItems = isExpanded ? items : items.slice(0, COLLAPSED_ROW_COUNT);
    const toggleLabel = isExpanded ? t`Show less` : t({ message: plural(hiddenCount, { one: 'Show # more', other: 'Show # more' }) });

    return (
        <StatsSection title={title} subtitle={footnote}>
            {visibleItems.map(renderItem)}
            {hiddenCount > 0 ? <StatsSectionToggleRow label={toggleLabel} testID={toggleTestID} onPress={onToggleExpanded} /> : null}
            {pinnedRow}
        </StatsSection>
    );
};
