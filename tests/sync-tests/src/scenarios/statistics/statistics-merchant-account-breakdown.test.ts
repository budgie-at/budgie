import {
    AccountTypeEnum,
    HOUSEHOLD_SYNC_ZONE,
    LanguageEnum,
    SpendingKindEnum,
    StatisticsRepository,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    DEFAULT_INSTRUMENT_ID,
    earn,
    JUNE_FILTERS,
    JUNE_PERIOD,
    juneAt,
    seed,
    seedDirectTransfer,
    seedEuroHryvniaAccounts,
    seedStarbucksRefund,
    spend,
    testDb,
    TestLayer
} from '../../harness';

describe('statistics merchant and account breakdowns', () => {
    it.effect('groups expenses by title, sums them and orders by amount', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 30, 'Silpo', juneAt(3));
            yield* spend(account.id, 20, 'Silpo', juneAt(4));
            yield* spend(account.id, 10, 'ATB', juneAt(5));

            const rows = yield* statisticsRepository.getFinanceMerchantsQuery(
                SpendingKindEnum.EXPENSE,
                JUNE_FILTERS,
                DEFAULT_INSTRUMENT_ID
            );

            expect(rows).toEqual([
                { title: 'Silpo', amount: convertToMicroUnits(50), transactionCount: 2, isValued: true },
                { title: 'ATB', amount: convertToMicroUnits(10), transactionCount: 1, isValued: true }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('groups income by title', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* earn(account.id, 900, 'ACME SALARY', juneAt(1));
            yield* spend(account.id, 30, 'Silpo', juneAt(10));

            const rows = yield* statisticsRepository.getFinanceMerchantsQuery(SpendingKindEnum.INCOME, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID);

            expect(rows).toEqual([{ title: 'ACME SALARY', amount: convertToMicroUnits(900), transactionCount: 1, isValued: true }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('groups expenses by account with the account title', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const card = yield* seed.account({ title: 'Card' });
            const cash = yield* seed.account({ title: 'Cash', type: AccountTypeEnum.CASH });

            yield* spend(card.id, 30, 'Silpo', juneAt(10));
            yield* spend(cash.id, 70, 'Market', juneAt(10));

            const rows = yield* statisticsRepository.getExpenseByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID);

            expect(rows.map(({ account, amount }) => ({ title: account.title, amount }))).toEqual([
                { title: 'Cash', amount: convertToMicroUnits(70) },
                { title: 'Card', amount: convertToMicroUnits(30) }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('excludes transfers between own accounts', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const source = yield* seed.account({ title: 'Source' });
            const target = yield* seed.account({ title: 'Target' });

            yield* seedDirectTransfer(source.id, target.id, 80, 'Move savings');

            expect(
                yield* statisticsRepository.getFinanceMerchantsQuery(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)
            ).toEqual([]);
            expect(yield* statisticsRepository.getExpenseByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('nets a refund against the original purchase', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;

            yield* seedStarbucksRefund;

            const rows = yield* statisticsRepository.getFinanceMerchantsQuery(
                SpendingKindEnum.EXPENSE,
                JUNE_FILTERS,
                DEFAULT_INSTRUMENT_ID
            );

            expect(rows.map(({ title, amount }) => ({ title, amount }))).toEqual([{ title: 'STARBUCKS', amount: convertToMicroUnits(60) }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts foreign-currency spending into the base currency', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { euro, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();

            yield* spend(euroAccount.id, 5, 'Silpo', juneAt(10));
            yield* spend(hryvniaAccount.id, 1000, 'Silpo', juneAt(10));

            const rows = yield* statisticsRepository.getFinanceMerchantsQuery(SpendingKindEnum.EXPENSE, JUNE_FILTERS, euro.id);

            expect(rows).toEqual([{ title: 'Silpo', amount: convertToMicroUnits(25), transactionCount: 2, isValued: true }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('includes both inclusive period edges and nothing outside them', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, 'on-start', JUNE_PERIOD.from);
            yield* spend(account.id, 10, 'on-end', JUNE_PERIOD.to);
            yield* spend(account.id, 10, 'before', new Date(JUNE_PERIOD.from.getTime() - 1000));
            yield* spend(account.id, 10, 'after', new Date(JUNE_PERIOD.to.getTime() + 1000));

            const rows = yield* statisticsRepository.getFinanceMerchantsQuery(
                SpendingKindEnum.EXPENSE,
                JUNE_FILTERS,
                DEFAULT_INSTRUMENT_ID
            );

            expect(rows.map(({ title }) => title).sort()).toEqual(['on-end', 'on-start']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns no rows when nothing was spent in the period', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;

            expect(
                yield* statisticsRepository.getFinanceMerchantsQuery(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)
            ).toEqual([]);
            expect(yield* statisticsRepository.getIncomeByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('agrees with the category breakdown over debt, inactive, household and foreign-currency accounts', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { euro, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();
            const debtAccount = yield* seed.account({ title: 'Loan', type: AccountTypeEnum.DEBT, instrumentId: euro.id });
            const inactiveAccount = yield* seed.account({ title: 'Old card', instrumentId: euro.id, isActive: false });
            const householdAccount = yield* seed.account({ title: 'Partner card', instrumentId: euro.id });

            yield* spend(euroAccount.id, 40, 'Silpo', juneAt(10));
            yield* spend(hryvniaAccount.id, 500, 'Market', juneAt(10));
            yield* spend(debtAccount.id, 999, 'Loan payment', juneAt(10));
            yield* spend(inactiveAccount.id, 15, 'Closed shop', juneAt(10));
            yield* spend(householdAccount.id, 25, 'Shared groceries', juneAt(10));
            yield* testDb.$client.unsafe('UPDATE accounts SET sync_zone = ? WHERE id = ?', [HOUSEHOLD_SYNC_ZONE, householdAccount.id]);
            yield* testDb.$client.unsafe('DELETE FROM sync_outbox WHERE sync_id = (SELECT sync_id FROM accounts WHERE id = ?)', [
                householdAccount.id
            ]);

            const sum = (rows: readonly { readonly amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);
            const merchantTotal = sum(
                yield* statisticsRepository.getFinanceMerchantsQuery(SpendingKindEnum.EXPENSE, JUNE_FILTERS, euro.id)
            );
            const accountTotal = sum(yield* statisticsRepository.getExpenseByAccountQuery(JUNE_FILTERS, euro.id));
            const categoryTotal = sum(yield* statisticsRepository.getExpenseByCategoryQuery(JUNE_FILTERS, euro.id, LanguageEnum.EN));

            expect(accountTotal).toBe(merchantTotal);
            expect(categoryTotal).toBe(merchantTotal);
            expect(merchantTotal).toBe(convertToMicroUnits(40 + 10 + 15 + 25));
        }).pipe(Effect.provide(TestLayer))
    );
});
