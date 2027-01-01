import { AccountDebtTypeEnum, AccountTypeEnum, convertToMicroUnits } from '@budgie/contracts';
import { MoneyCheckTool, SavingsPlanTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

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

const toolLayer = financeToolTestLayer(Layer.merge(MoneyCheckTool.layer, SavingsPlanTool.layer));

describe('MONEY_CHECK tool', () => {
    it.effect('reports net worth and says the runway needs more history on an empty database', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(100));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                net_worth: '€100.00',
                account_scope: 'active owned accounts, regardless of net worth settings',
                in_crypto: '€0.00',
                in_stocks: '€0.00',
                in_savings: '€0.00',
                in_bank_and_cash: '€100.00',
                months_money_lasts: 'unknown, there is not enough history yet to calculate it'
            });
            expect(result.note).toBe('INSUFFICIENT_HISTORY_FOR_RUNWAY');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('does not claim income covers expenses when all recorded activity is zero', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const now = yield* DateTime.nowAsDate;

            yield* spend(euroAccount.id, 0, 'No charge', new Date(now.getFullYear(), now.getMonth() - 4, 12, 12));

            const result = yield* tool.run({});

            expect(result.note).toBe('INSUFFICIENT_HISTORY_FOR_RUNWAY');
            expect(toFieldRecord(result.summary)).not.toHaveProperty('monthly_left_over');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('withholds runway and inferred saving rates when unvalued ledger entries cancel in the account balance', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const savings = yield* SavingsPlanTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const currency = yield* seed.instrument({ code: 'XTS', name: 'Unquoted', symbol: 'X' });
            const wallet = yield* seed.account({ instrumentId: currency.id, type: AccountTypeEnum.BANK });
            const now = yield* DateTime.nowAsDate;
            const date = new Date(now.getFullYear(), now.getMonth() - 1, 7, 12);

            yield* seedRunwayHistory(euroAccount.id);
            yield* earn(wallet.id, 200, 'Deposit', date);
            yield* spend(wallet.id, 200, 'Purchase', date);

            const overview = yield* tool.run({});
            const inferred = yield* savings.run({ target: 2000 });
            const explicit = yield* savings.run({ target: 2000, monthly: 500 });

            expect(overview.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
            expect(inferred.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
            expect(toFieldRecord(explicit.summary)).toMatchObject({ months_needed: '4' });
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
                runway_scope: expect.stringContaining('active owned bank'),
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
            const foreign = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const wallet = yield* seed.account({ title: 'Wallet', type: AccountTypeEnum.BANK, instrumentId: foreign.id, includeInNetWorth: false });

            yield* seedLedgerBalance(wallet.id, convertToMicroUnits(1));

            const result = yield* tool.run({ price: 100 });

            expect(result.summary).toEqual([]);
            expect(result.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('ignores a missing rate for a nonpayment account when checking a price', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euro } = yield* seedBitcoinCryptoAccount(convertToMicroUnits(1));
            const wallet = yield* seed.account({ title: 'Wallet', type: AccountTypeEnum.CASH, instrumentId: euro.id });

            yield* seedLedgerBalance(wallet.id, convertToMicroUnits(500));

            const result = yield* tool.run({ price: 250 });

            expect(toFieldRecord(result.summary)).toMatchObject({ bank_and_cash_after: '€250.00' });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('requires a tracked ledger in all three baseline months before reporting spending growth', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const now = yield* DateTime.nowAsDate;
            const month = (monthsAgo: number) => new Date(now.getFullYear(), now.getMonth() - monthsAgo, 10, 12);
            const food = yield* seed.category('Food');

            yield* spend(euroAccount.id, 100, 'Food', month(2), { categoryId: food.id });
            yield* spend(euroAccount.id, 120, 'Food', month(1), { categoryId: food.id });

            expect((yield* tool.run({})).rows).toEqual([]);

            yield* earn(euroAccount.id, 500, 'Income', month(3));
            yield* earn(euroAccount.id, 500, 'Income', month(4));

            const result = yield* tool.run({});

            expect(result.rows.map(toFieldRecord)).toEqual([
                { grew: 'Food', last_month: '€120.00', previous_three_month_average: '€33.33', more: '€86.67' }
            ]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('uses active own balances and debts independently from the net worth setting', () =>
        Effect.gen(function* () {
            const tool = yield* MoneyCheckTool;
            const { euro } = yield* seedEuroHryvniaAccounts();
            const excluded = { instrumentId: euro.id, includeInNetWorth: false };
            const wallet = yield* seed.account({ ...excluded, title: 'Cash', type: AccountTypeEnum.CASH });
            const savings = yield* seed.account({ ...excluded, title: 'Deposit', type: AccountTypeEnum.DEPOSIT });

            yield* seed.account({
                ...excluded,
                title: 'Loan',
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.BORROW,
                targetBalance: convertToMicroUnits(40)
            });
            yield* seed.account({
                ...excluded,
                title: 'Lent to Alex',
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.LENT,
                targetBalance: convertToMicroUnits(90)
            });
            yield* seedLedgerBalance(wallet.id, convertToMicroUnits(200));
            yield* seedLedgerBalance(savings.id, convertToMicroUnits(100));

            const price = yield* tool.run({ price: 250 });
            const overview = yield* tool.run({});

            expect(toFieldRecord(price.summary)).toMatchObject({ in_bank_and_cash: '€200.00', savings_after: '€50.00' });
            expect(toFieldRecord(overview.summary)).toMatchObject({
                net_worth: '€0.00',
                in_bank_and_cash: '€200.00',
                in_savings: '€100.00',
                debts_owed: '€40.00',
                left_if_debts_paid: '€260.00'
            });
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
