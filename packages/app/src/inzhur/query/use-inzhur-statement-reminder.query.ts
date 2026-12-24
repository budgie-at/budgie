import {
    AccountEntityTable,
    BankIntegrationEntityTable,
    SyncEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { withInzhurSetupService } from '../utils/with-inzhur-setup-service.util';

const inzhurStatementReminderAtom = databaseQueryAtom(
    [AccountEntityTable, BankIntegrationEntityTable, SyncEntityTable, TransactionEntityTable, TransactionEntryEntityTable],
    withInzhurSetupService(inzhurSetupService => inzhurSetupService.findStatementReminder(new Date()))
);

export const useInzhurStatementReminderQuery = () =>
    AsyncResult.getOrElse(useLiveAtomValue(inzhurStatementReminderAtom), () => null) ?? null;
