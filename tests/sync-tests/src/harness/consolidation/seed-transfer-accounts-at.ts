import { ExternalSourceEnum, PRECISION } from '@budgie/contracts';
import { TransactionTransferService } from '@budgie/ledger';
import * as Effect from 'effect/Effect';

import { testQueryService } from '../db/test-query-service';
import { seed } from '../seed/seed';
import { seedBankPair } from '../seed/seed-bank-pair';

const AMOUNT = 10 * PRECISION;
const MINUTE = 60_000;

export const seedTransferAccountsAt = Effect.fnUntraced(function* (start: Date) {
    const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
    const card = yield* seed.account({ title: 'Card' });
    const savings = yield* seed.bankSyncAccount('Savings', ExternalSourceEnum.MONOBANK, null);
    const at = (externalId: string | null, minutes: number) => ({
        externalId,
        operatedAt: new Date(start.getTime() + minutes * MINUTE)
    });
    const side = (accountId: number, toIban: string | null = null) => ({ accountId, amount: AMOUNT, mccCategoryId, toIban });
    const income = (externalId: string | null, minutes: number, toIban: string | null = null, accountId = savings.id) =>
        seedBankPair.income(at(externalId, minutes), side(accountId, toIban));
    const expense = (externalId: string, minutes: number, accountId: number = card.id) =>
        seedBankPair.expense(at(externalId, minutes), side(accountId));
    const transfer = Effect.fnUntraced(function* (externalId: string, minutes: number, accountId: number = savings.id) {
        const converted = yield* expense(externalId, minutes);
        yield* (yield* TransactionTransferService).convertExpenseToTransfer({
            id: converted.id,
            accountId,
            customExchangeRate: 0,
            feeEntries: []
        });

        return converted;
    });

    const manualTransfer = Effect.fnUntraced(function* (minutes: number) {
        yield* seed.directTransfer({
            exchangeRate: 1,
            operatedAt: new Date(start.getTime() + minutes * MINUTE),
            sourceAccountId: card.id,
            sourceAmount: AMOUNT,
            sourceEntryExchangeRate: 1,
            targetAccountId: savings.id,
            targetAmount: AMOUNT,
            title: 'manual',
            toIban: null
        });

        return yield* expense('bank-expense', minutes);
    });
    const plainIncome = (externalId: string, minutes: number) =>
        seedBankPair.income(at(externalId, minutes), { accountId: savings.id, amount: AMOUNT });

    return { card, expense, income, manualTransfer, plainIncome, savings, transfer };
});
