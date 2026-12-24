import {
    AccountEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryPositionRepository
} from '@budgie/contracts';

import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { sortUniqueNumbers } from '../../@generic/utils/sort-unique-numbers.util';

const brokerageCashReturnFamily = databaseQueryFamily(
    [AccountEntityTable, TransactionEntityTable, TransactionEntryEntityTable],
    TransactionEntryPositionRepository,
    (repository, [accountIds, baseInstrumentId]: readonly [readonly number[], number]) =>
        repository.findCashReturn(accountIds, baseInstrumentId)
);

export const brokerageCashReturnAtom = ([accountIds, baseInstrumentId]: readonly [readonly number[], number]) =>
    brokerageCashReturnFamily([sortUniqueNumbers(accountIds), baseInstrumentId]);
