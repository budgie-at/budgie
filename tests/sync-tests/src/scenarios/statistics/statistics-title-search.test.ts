import { AccountTypeEnum, LanguageEnum, StatisticsRepository, convertToMicroUnits } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    buildTitleSearchQuery,
    explainQueryPlan,
    juneAt,
    seed,
    seedDirectTransfer,
    seedEuroHryvniaAccounts,
    seedStarbucksRefund,
    spend,
    TestLayer
} from '../../harness';

const seedCardSpending = (entries: readonly (readonly [title: string, day: number])[]) =>
    seed
        .account({ title: 'Card' })
        .pipe(
            Effect.tap(account => Effect.forEach(entries, ([title, day]) => spend(account.id, 10, title, juneAt(day)), { discard: true }))
        );

describe('statistics title search', () => {
    it.effect('matches a title substring regardless of ASCII case', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;

            yield* seedCardSpending([
                ['Silpo Market', 3],
                ['ATB', 4]
            ]);

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('silpo'));

            expect(rows.map(({ title }) => title)).toEqual(['Silpo Market']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('trims the query before matching', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;

            yield* seedCardSpending([['Silpo Market', 3]]);

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('  silpo \n'));

            expect(rows.map(({ title }) => title)).toEqual(['Silpo Market']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns nothing for a blank query without running any SQL', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;

            yield* seedCardSpending([['Silpo Market', 3]]);

            const blankSearch = statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('   '));

            expect(yield* blankSearch).toEqual([]);
            expect(yield* explainQueryPlan(blankSearch)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches Cyrillic titles typed in a different case', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, 'Сільпо', juneAt(3));

            const upper = yield* statisticsRepository.findTransactionsByTitleQuery(
                buildTitleSearchQuery('СІЛЬПО', { language: LanguageEnum.UK })
            );
            const lower = yield* statisticsRepository.findTransactionsByTitleQuery(
                buildTitleSearchQuery('сільпо', { language: LanguageEnum.UK })
            );

            expect(upper.map(({ title }) => title)).toEqual(['Сільпо']);
            expect(lower.map(({ title }) => title)).toEqual(['Сільпо']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches a two-word Cyrillic title stored in title case or sentence case', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, 'Нова Пошта', juneAt(3));
            yield* spend(account.id, 10, 'Нова пошта', juneAt(4));
            yield* spend(account.id, 10, 'Укрпошта', juneAt(5));

            const lower = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('нова пошта'));
            const upper = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('НОВА ПОШТА'));

            expect(lower.map(({ title }) => title)).toEqual(['Нова пошта', 'Нова Пошта']);
            expect(upper.map(({ title }) => title)).toEqual(['Нова пошта', 'Нова Пошта']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches a Cyrillic title stored in mixed case and honours the limit', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, 'НОВА Пошта', juneAt(3));
            yield* spend(account.id, 10, 'нОвА пОшТа', juneAt(4));
            yield* spend(account.id, 10, 'Укрпошта', juneAt(5));

            const found = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('нова пошта'));
            const limited = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('нова пошта', { limit: 1 }));

            expect(found.map(({ title }) => title)).toEqual(['нОвА пОшТа', 'НОВА Пошта']);
            expect(limited.map(({ title }) => title)).toEqual(['нОвА пОшТа']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches the comment when the title is empty', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, '', juneAt(3), { comment: 'POS payment at Rozetka' });

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('rozetka'));

            expect(rows.map(({ comment }) => comment)).toEqual(['POS payment at Rozetka']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('treats percent in the query literally', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, '100% Juice', juneAt(3));
            yield* spend(account.id, 10, 'Silpo', juneAt(4));

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('%'));

            expect(rows.map(({ title }) => title)).toEqual(['100% Juice']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns newest first, honours the limit and excludes transfers and debt accounts', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });
            const target = yield* seed.account({ title: 'Target' });
            const debtAccount = yield* seed.account({ title: 'Loan', type: AccountTypeEnum.DEBT });

            yield* spend(account.id, 10, 'Silpo one', juneAt(3));
            yield* spend(account.id, 10, 'Silpo two', juneAt(5));
            yield* spend(account.id, 10, 'Silpo three', juneAt(7));
            yield* spend(debtAccount.id, 10, 'Silpo loan', juneAt(8));
            yield* seedDirectTransfer(account.id, target.id, 10, 'Silpo transfer');

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('silpo', { limit: 2 }));

            expect(rows.map(({ title }) => title)).toEqual(['Silpo three', 'Silpo two']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns the account amount, the base amount and the instrument for a foreign purchase', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { euro, hryvnia, hryvniaAccount } = yield* seedEuroHryvniaAccounts();

            yield* spend(hryvniaAccount.id, 1000, 'Silpo', juneAt(3));

            const [row] = yield* statisticsRepository.findTransactionsByTitleQuery(
                buildTitleSearchQuery('silpo', { defaultInstrumentId: euro.id })
            );

            expect(row).toMatchObject({
                amount: convertToMicroUnits(1000),
                baseAmount: convertToMicroUnits(20),
                instrumentId: hryvnia.id,
                instrumentCode: hryvnia.code,
                instrumentSymbol: hryvnia.symbol
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('limits matches to the period and returns nothing for an unknown title', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* spend(account.id, 10, 'Silpo', juneAt(3));
            yield* spend(account.id, 10, 'Silpo May', new Date(2026, 4, 30, 12));

            const inJune = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('silpo'));
            const unknown = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('nothing here'));

            expect(inJune.map(({ title }) => title)).toEqual(['Silpo']);
            expect(unknown).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lists a split transaction once with its entries summed', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const account = yield* seed.account({ title: 'Card' });

            yield* seed.manualExpense({
                accountId: account.id,
                amount: convertToMicroUnits(7),
                operatedAt: juneAt(3),
                title: 'Silpo split',
                entries: [
                    { amount: convertToMicroUnits(3), categoryId: null },
                    { amount: convertToMicroUnits(4), categoryId: null }
                ]
            });

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('silpo'));

            expect(rows.map(({ title, amount }) => ({ title, amount }))).toEqual([
                { title: 'Silpo split', amount: convertToMicroUnits(7) }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lists a refunded purchase at its gross amount, without netting the refund', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;

            yield* seedStarbucksRefund;

            const rows = yield* statisticsRepository.findTransactionsByTitleQuery(buildTitleSearchQuery('starbucks'));

            expect(rows.map(({ amount }) => amount)).toEqual([convertToMicroUnits(100)]);
        }).pipe(Effect.provide(TestLayer))
    );
});
