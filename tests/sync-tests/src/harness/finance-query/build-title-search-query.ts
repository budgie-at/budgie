import { LanguageEnum } from '@budgie/contracts';

import { DEFAULT_INSTRUMENT_ID, JUNE_FILTERS } from './finance-query.constant';

import type { TransactionTitleSearchQueryInterface } from '@budgie/contracts';

export const buildTitleSearchQuery = (
    titleQuery: string,
    overrides: Partial<TransactionTitleSearchQueryInterface> = {}
): TransactionTitleSearchQueryInterface => ({
    filters: JUNE_FILTERS,
    titleQuery,
    defaultInstrumentId: DEFAULT_INSTRUMENT_ID,
    language: LanguageEnum.EN,
    limit: 8,
    ...overrides
});
