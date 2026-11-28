import { isNotEmptyArray } from '@rnw-community/shared';

import { FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';

import type { FinanceToolResultInterface } from '@budgie/ai';

export const buildUnresolvedNameResult = (candidateTitles: readonly string[]): FinanceToolResultInterface => ({
    summary: [],
    rows: candidateTitles.map(title => [{ key: 'candidate', value: title }]),
    resolvedPeriod: null,
    resolvedNames: [],
    note: isNotEmptyArray(candidateTitles) ? FINANCE_TOOL_NOTE.AMBIGUOUS_NAME : FINANCE_TOOL_NOTE.NO_MATCHING_NAME
});
