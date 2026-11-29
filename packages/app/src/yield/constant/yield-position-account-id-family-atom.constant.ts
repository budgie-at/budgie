import {
    AccountEntityTable,
    InstrumentEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    YieldRepository
} from '@budgie/contracts';

import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

export const yieldPositionAccountIdFamily = databaseQueryFamily(
    [TransactionEntityTable, TransactionEntryEntityTable, AccountEntityTable, InstrumentEntityTable],
    YieldRepository,
    (repository, transactionId: number) => repository.findPositionAccountId(transactionId)
);
