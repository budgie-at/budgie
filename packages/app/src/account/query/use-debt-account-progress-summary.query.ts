import { AccountBalanceRepository, AccountEntityTable, DebtEventEntityTable } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

import { useCachedMicroUnitQuery } from './use-cached-micro-unit.query';

import type { DebtAccountProgressSummaryInterface } from '@budgie/contracts';

const EMPTY_DEBT_ACCOUNT_PROGRESS_SUMMARY: DebtAccountProgressSummaryInterface = {
    outstandingAmount: 0,
    overpaidAmount: 0,
    paidAmount: 0,
    percentage: 0,
    totalAmount: 0
};

const emptyDebtAccountProgressAtom = Atom.make<AsyncResult.AsyncResult<readonly DebtAccountProgressSummaryInterface[] | null>>(
    AsyncResult.success(null)
);

export const debtAccountProgressAtom = databaseQueryFamily(
    [AccountEntityTable, DebtEventEntityTable],
    AccountBalanceRepository,
    (accountBalanceRepository, accountId: number) => accountBalanceRepository.getDebtAccountProgressByAccountId(accountId)
);

export const useDebtAccountProgressSummaryQuery = (accountId: number, isEnabled = true): DebtAccountProgressSummaryInterface | null => {
    const result = useLiveAtomValue(isEnabled ? debtAccountProgressAtom(accountId) : emptyDebtAccountProgressAtom);
    const rows = AsyncResult.getOrElse(result, () => null);
    const row = rows?.at(0);
    const outstandingAmount = useCachedMicroUnitQuery(row?.outstandingAmount);
    const overpaidAmount = useCachedMicroUnitQuery(row?.overpaidAmount);
    const paidAmount = useCachedMicroUnitQuery(row?.paidAmount);
    const totalAmount = useCachedMicroUnitQuery(row?.totalAmount);

    if (!isEnabled || AsyncResult.isInitial(result) || !isDefined(rows)) {
        return null;
    }

    if (!isDefined(row)) {
        return EMPTY_DEBT_ACCOUNT_PROGRESS_SUMMARY;
    }

    return {
        outstandingAmount,
        overpaidAmount,
        paidAmount,
        percentage: row.percentage,
        totalAmount
    };
};
