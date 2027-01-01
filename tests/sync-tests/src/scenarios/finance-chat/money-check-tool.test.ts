import { AccountTypeEnum, convertToMicroUnits } from '@budgie/contracts';
import { MoneyCheckTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import {
    earn,
    financeToolTestLayer,
    seed,
    seedBitcoinCryptoAccount,
    seedEuroHryvniaAccounts,
    seedLedgerBalance,
    seedRunwayHistory,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(MoneyCheckTool.layer);

describe('MONEY_CHECK tool', () => {
    it.effect('reports net worth and says the runway needs more history on an empty database', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(100));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                net_worth: '€100.00',
                in_crypto: '€0.00',
                in_stocks: '€0.00',
                in_savings: '€0.00',
                in_bank_and_cash: '€100.00',
                months_money_lasts: 'unknown, there is not enough history yet to calculate it'
            });
            expect(result.note).toBe('INSUFFICIENT_HISTORY_FOR_RUNWAY');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says the money does not run out when income is above spending', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedRunwayHistory(euroAccount.id);
            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(5000));

            const result = yield* tool.run({});
            const summary = toFieldRecord(result.summary);

            expect(Object.keys(summary)).toEqual(
                expect.arrayContaining(['net_worth', 'monthly_spending', 'monthly_income', 'monthly_left_over', 'months_without_income'])
            );
            expect(summary).not.toHaveProperty('months_money_lasts');
            expect(result.note).toBe('INCOME_COVERS_SPENDING_SO_MONEY_GROWS_WHILE_INCOME_CONTINUES');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('estimates the runway in months when spending is above income', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const now = yield* DateTime.nowAsDate;

            yield* Effect.forEach(
                [1, 2, 3, 4],
                monthsAgo =>
                    Effect.all([
                        earn(euroAccount.id, 1000, 'ACME SALARY', new Date(now.getFullYear(), now.getMonth() - monthsAgo, 10, 12)),
                        spend(euroAccount.id, 3000, 'Rent', new Date(now.getFullYear(), now.getMonth() - monthsAgo, 12, 12))
                    ]),
                { discard: true }
            );
            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(9000));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toMatchObject({
                months_money_lasts: '4.5',
                months_without_income: '3.0',
                months_without_income_or_savings: '3.0'
            });
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('withholds price checks if an active account cannot be valued', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { bitcoin } = yield* seedBitcoinCryptoAccount();
            const wallet = yield* seed.account({ title: 'Wallet', type: AccountTypeEnum.BANK, instrumentId: bitcoin.id });

            yield* seedLedgerBalance(wallet.id, convertToMicroUnits(1));

            const result = yield* tool.run({ price: 100 });

            expect(result.summary).toEqual([]);
            expect(result.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('checks a price against bank and cash first and savings second', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();
            const savings = yield* seed.account({ title: 'Savings', type: AccountTypeEnum.SAVINGS, instrumentId: euro.id });

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(1000));
            yield* seedLedgerBalance(savings.id, convertToMicroUnits(500));

            const [cash, withSavings, tooMuch] = yield* Effect.forEach([800, 1200, 2000], price => tool.run({ price }));

            expect(toFieldRecord(cash.summary)).toMatchObject({ covered_before_bills: 'yes, from bank and cash', bank_and_cash_after: '€200.00' });
            expect(toFieldRecord(withSavings.summary)).toMatchObject({
                covered_before_bills: 'only by using savings',
                short_in_bank_and_cash: '€200.00',
                savings_after: '€300.00'
            });
            expect(toFieldRecord(tooMuch.summary)).toMatchObject({ covered_before_bills: 'no', still_missing: '€500.00' });
        }).pipe(Effect.provide(toolLayer))
    );
});
