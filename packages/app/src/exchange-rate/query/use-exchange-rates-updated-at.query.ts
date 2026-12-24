import { ExchangeRateEntityTable } from '@budgie/contracts';
import { ExchangeRateRepository } from '@budgie/market';
import * as Effect from 'effect/Effect';

import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

export const exchangeRatesUpdatedAtAtom = databaseQueryAtom(
    [ExchangeRateEntityTable],
    Effect.flatMap(ExchangeRateRepository, exchangeRateRepository => exchangeRateRepository.getLatestUpdatedAt)
);
