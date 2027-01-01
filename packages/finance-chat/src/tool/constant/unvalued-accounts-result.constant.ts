import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export const UNVALUED_ACCOUNTS_RESULT: FinanceToolResultInterface = {
    summary: [],
    rows: [],
    resolvedPeriod: null,
    periods: [],
    resolvedNames: [],
    note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES',
    visual: null
};
