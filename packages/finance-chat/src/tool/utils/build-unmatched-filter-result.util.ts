import { FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { ResolvedFinancePeriodInterface } from '../interface/resolved-finance-period.interface';

export const buildUnmatchedFilterResult = (
    unmatchedName: string,
    period: Pick<ResolvedFinancePeriodInterface, 'from' | 'label' | 'to'>
): FinanceToolResultInterface => ({
    summary: [{ key: 'filter', value: `no match for "${unmatchedName}"` }],
    rows: [],
    resolvedPeriod: period.label,
    periods: [{ from: period.from, to: period.to }],
    resolvedNames: [],
    note: FINANCE_TOOL_NOTE.UNMATCHED_FILTER,
    visual: null
});
