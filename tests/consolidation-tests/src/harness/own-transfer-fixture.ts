import { PRECISION } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { fetchLedgerBalances } from './consolidation-revert-audit';
import { IBAN_BRIDGE_TRANSFER_MCC } from './iban-bridge-topology';
import { testQueryService, testSeedService } from './test-context';

export const AMOUNT = 10 * PRECISION;
export const OPERATED_AT = new Date('2026-05-20T10:00:00');
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;

export const after = (milliseconds: number) => new Date(OPERATED_AT.getTime() + milliseconds);

export const seedOwnTransferAccounts = Effect.gen(function* () {
    const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
    const { fromAccount, toAccount } = yield* testSeedService.accountPair();
    const side = (accountId: number) => ({ accountId, amount: AMOUNT, mccCategoryId });
    const expense = (externalId = 'out-0', milliseconds = 4 * SECOND) =>
        testSeedService.bankPairExpense({ externalId, operatedAt: after(milliseconds) }, side(fromAccount.id));
    const income = (externalId: string | null = 'in-0', milliseconds = 5 * SECOND) =>
        testSeedService.bankPairIncome({ externalId, operatedAt: after(milliseconds) }, side(toAccount.id));
    const balances = fetchLedgerBalances([fromAccount.id, toAccount.id]).pipe(Effect.map(rows => rows.map(([, amount]) => amount)));

    return { balances, expense, fromAccount, income, toAccount };
});
