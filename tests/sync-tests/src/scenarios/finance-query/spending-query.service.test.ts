import { SpendingQueryService } from '@app/finance-query/service/spending-query.service';
import { LanguageEnum, SpendingKindEnum, TransactionTypeEnum, convertToMicroUnits } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    buildTitleSearchQuery,
    DEFAULT_INSTRUMENT_ID,
    earn,
    JUNE_FILTERS,
    juneAt,
    seed,
    seedEuroHryvniaAccounts,
    spend,
    TestLayer
} from '../../harness';

describe('SpendingQueryService', () => {
    it.effect('returns income and expense totals and zeros for an empty period', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const account = yield* seed.account({ title: 'Card' });

            expect(yield* spendingQueryService.totals(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)).toEqual({ income: 0, expense: 0 });

            yield* spend(account.id, 30, 'Silpo', juneAt(3));
            yield* earn(account.id, 900, 'ACME SALARY', juneAt(1));

            expect(yield* spendingQueryService.totals(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)).toEqual({
                income: convertToMicroUnits(900),
                expense: convertToMicroUnits(30)
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('checks conversion coverage by kind and accepts stored base amounts without a current quote', () =>
        Effect.gen(function* () {
            const query = yield* SpendingQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();
            const instrument = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const wallet = yield* seed.account({ instrumentId: instrument.id });

            expect(yield* query.checkedTotals(JUNE_FILTERS, euro.id)).toEqual({
                income: 0,
                expense: 0,
                incomeComplete: true,
                expenseComplete: true,
                hasActivity: false
            });

            yield* spend(euroAccount.id, 100, 'Known', juneAt(4));
            yield* spend(wallet.id, 200, 'No quote', juneAt(6));
            yield* seed.valuedIncome({
                accountId: wallet.id,
                title: 'Stored valuation',
                amount: convertToMicroUnits(300),
                operatedAt: juneAt(2),
                baseInstrumentId: euro.id,
                baseAmount: convertToMicroUnits(30),
                baseExchangeRate: 0.1
            });

            expect(yield* query.checkedTotals(JUNE_FILTERS, euro.id)).toEqual({
                income: convertToMicroUnits(30),
                expense: convertToMicroUnits(100),
                incomeComplete: true,
                expenseComplete: false,
                hasActivity: true
            });

            yield* earn(wallet.id, 300, 'Unvalued', juneAt(8));

            expect(yield* query.checkedTotals(JUNE_FILTERS, euro.id)).toMatchObject({ incomeComplete: false, expenseComplete: false });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('excludes transfer principal from activity but includes offsetting income and expenses', () =>
        Effect.gen(function* () {
            const query = yield* SpendingQueryService;
            const source = yield* seed.account({ title: 'Source' });
            const target = yield* seed.account({ title: 'Target' });
            const totals = query.checkedTotals({ ...JUNE_FILTERS, asOf: juneAt(15) }, source.instrumentId);

            yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: juneAt(1),
                sourceAccountId: source.id,
                sourceAmount: convertToMicroUnits(10),
                sourceEntryExchangeRate: 1,
                targetAccountId: target.id,
                targetAmount: convertToMicroUnits(10),
                toIban: null
            });

            expect(yield* totals).toMatchObject({ hasActivity: false, income: 0, expense: 0 });

            yield* earn(source.id, 10, 'Income', juneAt(2));
            yield* spend(source.id, 10, 'Expense', juneAt(3));

            expect(yield* totals).toMatchObject({ hasActivity: true, income: convertToMicroUnits(10), expense: convertToMicroUnits(10) });
            expect(yield* totals).toEqual(yield* query.checkedTotals(JUNE_FILTERS, source.instrumentId));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects stored foreign estimates and fallback quotes only for dated insights', () =>
        Effect.gen(function* () {
            const query = yield* SpendingQueryService;
            const { euro, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();
            const income = {
                amount: convertToMicroUnits(100),
                operatedAt: juneAt(1),
                title: 'Unconfirmed',
                baseInstrumentId: euro.id,
                baseExchangeRate: null
            };
            const filters = { ...JUNE_FILTERS, asOf: juneAt(15) };
            const totals = query.checkedTotals(filters, euro.id);

            yield* seed.valuedIncome({ ...income, accountId: euroAccount.id, baseAmount: income.amount });
            expect(yield* totals).toMatchObject({ incomeComplete: true, income: income.amount });

            yield* seed.valuedIncome({ ...income, accountId: hryvniaAccount.id, baseAmount: convertToMicroUnits(42) });
            expect(yield* totals).toMatchObject({ incomeComplete: false, expenseComplete: true });
            expect(yield* query.checkedTotals(JUNE_FILTERS, euro.id)).toMatchObject({
                incomeComplete: true,
                income: convertToMicroUnits(142)
            });

            yield* spend(hryvniaAccount.id, 100, 'Spot rate only', juneAt(4));

            expect(yield* totals).toMatchObject({ expenseComplete: false });
            expect(yield* query.checkedTotals(JUNE_FILTERS, euro.id)).toMatchObject({
                expenseComplete: true,
                expense: convertToMicroUnits(2)
            });
            expect(yield* query.largestPurchase(filters, euro.id)).toMatchObject({ isValued: false });
            expect(yield* query.byCategory(SpendingKindEnum.EXPENSE, filters, euro.id, LanguageEnum.EN)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('groups by category with ids and titles and switches between expense and income', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const account = yield* seed.account({ title: 'Card' });
            const food = yield* seed.category('Food');

            yield* spend(account.id, 30, 'Silpo', juneAt(3), { categoryId: food.id });
            yield* spend(account.id, 10, 'Taxi', juneAt(4));
            yield* spend(account.id, 500, 'ACME SALARY', juneAt(2), { categoryId: food.id, type: TransactionTypeEnum.INCOME });

            const expenseGroups = yield* spendingQueryService.byCategory(
                SpendingKindEnum.EXPENSE,
                JUNE_FILTERS,
                DEFAULT_INSTRUMENT_ID,
                LanguageEnum.EN
            );
            const incomeGroups = yield* spendingQueryService.byCategory(
                SpendingKindEnum.INCOME,
                JUNE_FILTERS,
                DEFAULT_INSTRUMENT_ID,
                LanguageEnum.EN
            );

            expect(expenseGroups).toEqual([
                { id: food.id, title: 'Food', amount: convertToMicroUnits(30), transactionCount: 1 },
                { id: null, title: null, amount: convertToMicroUnits(10), transactionCount: 1 }
            ]);
            expect(incomeGroups.map(({ id, amount }) => ({ id, amount }))).toEqual([{ id: food.id, amount: convertToMicroUnits(500) }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('groups by tag and reports untagged spending with a null id', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const account = yield* seed.account({ title: 'Card' });
            const trip = yield* seed.tag('Trip');
            const tagged = yield* spend(account.id, 30, 'Hotel', juneAt(3));

            yield* seed.transactionTag(tagged.id, trip.id);
            yield* spend(account.id, 10, 'Taxi', juneAt(4));

            const groups = yield* spendingQueryService.byTag(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID);

            expect(groups).toEqual([
                { id: trip.id, title: 'Trip', amount: convertToMicroUnits(30), transactionCount: 1 },
                { id: null, title: null, amount: convertToMicroUnits(10), transactionCount: 1 }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('groups by account with the account id and title', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const card = yield* seed.account({ title: 'Card' });

            yield* spend(card.id, 30, 'Silpo', juneAt(3));

            expect(yield* spendingQueryService.byAccount(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)).toEqual([
                { id: card.id, title: 'Card', amount: convertToMicroUnits(30), transactionCount: 1 }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('folds merchants by trimmed, case-insensitive displayed title', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 20, 'Silpo', juneAt(5));
            yield* spend(account.id, 4, 'Albert Heijn', juneAt(2));
            yield* spend(account.id, 8, '', juneAt(9), { comment: 'Albert Heijn' });
            yield* spend(account.id, 3, 'albert heijn ', juneAt(12));

            const groups = yield* spendingQueryService.byMerchant(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID);

            expect(groups).toEqual([
                { id: null, title: 'Silpo', amount: convertToMicroUnits(20), transactionCount: 1, isValued: true },
                { id: null, title: 'Albert Heijn', amount: convertToMicroUnits(15), transactionCount: 3, isValued: true }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('shows the stored comment as the merchant when the title is empty', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 4, '', juneAt(2), { comment: 'POS 4.00 EU K1 02.06.2026 ALBERT HEIJN' });

            const [group] = yield* spendingQueryService.byMerchant(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID);

            expect(group.title).toBe('POS 4.00 EU K1 02.06.2026 ALBERT HEIJN');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports a null title for a transaction without a title or comment, like the category and tag groups', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 5, '', juneAt(2));

            expect(yield* spendingQueryService.byMerchant(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)).toEqual([
                { id: null, title: null, amount: convertToMicroUnits(5), transactionCount: 1, isValued: true }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('finds transactions with the displayed title and base amount only when the currencies differ', () =>
        Effect.gen(function* () {
            const spendingQueryService = yield* SpendingQueryService;
            const { euro, hryvnia, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();

            yield* spend(euroAccount.id, 5, 'Albert Heijn', juneAt(4));
            yield* spend(hryvniaAccount.id, 1000, 'Albert Heijn UA', juneAt(6));
            yield* spend(euroAccount.id, 7, '', juneAt(8), { comment: 'ALBERT HEIJN' });

            const found = yield* spendingQueryService.findTransactions(buildTitleSearchQuery('albert', { defaultInstrumentId: euro.id }));

            expect(
                found.map(({ title, amount, baseAmount, instrument }) => ({ title, amount, baseAmount, code: instrument.code }))
            ).toEqual([
                { title: 'ALBERT HEIJN', amount: convertToMicroUnits(7), baseAmount: null, code: euro.code },
                { title: 'Albert Heijn UA', amount: convertToMicroUnits(1000), baseAmount: convertToMicroUnits(20), code: hryvnia.code },
                { title: 'Albert Heijn', amount: convertToMicroUnits(5), baseAmount: null, code: euro.code }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );
});
