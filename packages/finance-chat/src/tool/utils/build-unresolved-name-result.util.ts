import { FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export const buildUnresolvedNameResult = (candidateTitles: readonly string[]): FinanceToolResultInterface => ({
    summary: [],
    rows: candidateTitles.map(title => [{ key: 'candidate', value: title }]),
    resolvedPeriod: null,
    periods: [],
    resolvedNames: [],
    note: FINANCE_TOOL_NOTE.AMBIGUOUS_NAME,
    visual: null
});
