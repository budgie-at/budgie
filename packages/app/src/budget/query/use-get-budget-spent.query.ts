import {
    BudgetEntityTable,
    AccountEntityTable,
    BudgetSinkingFundEntityTable,
    ExchangeRateEntityTable,
    SettingsEntityTable,
    SyncOutboxEntityTable,
    SyncRecordEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable
} from '@budgie/contracts';

import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { BudgetProjectionService } from '../service/budget-projection.service';
import { fromBudgetProjectionKey } from '../utils/from-budget-projection-key.util';

import type { BudgetProjectionKeyInterface } from '../interface/budget-projection-key.interface';

export const budgetSpentAtom = databaseQueryFamily(
    [
        SyncRecordEntityTable,
        SyncOutboxEntityTable,
        SettingsEntityTable,
        TransactionEntryEntityTable,
        TransactionEntityTable,
        TransactionTagsEntityTable,
        AccountEntityTable,
        ExchangeRateEntityTable,
        BudgetEntityTable,
        BudgetSinkingFundEntityTable
    ],
    BudgetProjectionService,
    (budgetProjectionService, key: BudgetProjectionKeyInterface) =>
        budgetProjectionService.spent(fromBudgetProjectionKey(key), new Date(key.dayStart))
);
