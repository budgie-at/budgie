import { FindTransactionsTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    juneAt,
    seed,
    seedDirectTransfer,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(FindTransactionsTool.layer);

describe('FIND_TRANSACTIONS tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('finds a transaction by title without a base amount in the base currency', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ query: 'silpo', period: 'THIS_MONTH' });

            expect(result.note).toBeNull();
            expect(result.rows.map(toFieldRecord)).toEqual([{ date: '2026-06-05', type: 'expense', title: 'Silpo', amount: '€120.00' }]);
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-30');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('shows the amount in the transaction currency and the base amount when the currencies differ', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            const { hryvnia } = yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ query: 'market', period: 'THIS_MONTH' });

            expect(result.rows.map(toFieldRecord)).toEqual([
                {
                    date: '2026-06-11',
                    type: 'expense',
                    title: 'Market',
                    amount: `${hryvnia.symbol}500.00`,
                    inBase: '€10.00'
                }
            ]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('ranks individual purchases across the full year before limiting rows and excludes transfers and income', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            const { euroAccount, euro } = yield* seedFinanceSnapshotFixture();
            const other = yield* seed.account({ instrumentId: euro.id });
            yield* seedDirectTransfer(euroAccount.id, other.id, 5000, 'Own transfer');
            yield* spend(euroAccount.id, 1800, 'Previous year', new Date(2025, 11, 31, 12));
            yield* spend(euroAccount.id, 1299, 'Apple Store', new Date(2026, 0, 5, 12));

            for (let day = 1; day <= 9; day += 1) {
                yield* spend(euroAccount.id, 600, 'Rent', juneAt(day));
            }

            const result = yield* tool.run({ largest: true, period: 'THIS_YEAR' });

            expect(result.rows.map(toFieldRecord)).toEqual([
                { date: '2026-01-05', type: 'expense', title: 'Apple Store', amount: '€1,299.00' }
            ]);
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('compares in base currency, preferring the latest date and then the latest id for equal amounts', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            const { euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();
            yield* spend(euroAccount.id, 10, 'Earlier', juneAt(9));
            yield* spend(euroAccount.id, 10, 'First', juneAt(10));
            yield* spend(hryvniaAccount.id, 500, 'Last', juneAt(10));
            yield* spend(hryvniaAccount.id, 400, 'Smaller', juneAt(11));

            const result = yield* tool.run({ largest: true, period: 'THIS_MONTH' });

            expect(result.rows.map(toFieldRecord)).toEqual([{ date: '2026-06-10', type: 'expense', title: 'Last', amount: '€10.00' }]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('withholds the largest purchase when any candidate lacks a rate, even a small one', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            yield* seedFinanceSnapshotFixture();
            const instrument = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const wallet = yield* seed.account({ instrumentId: instrument.id });
            yield* spend(wallet.id, 1, 'Unknown quote', juneAt(8));

            const result = yield* tool.run({ largest: true, period: 'THIS_MONTH' });

            expect(result).toMatchObject({ rows: [], summary: [], note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES' });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('requires a title or a standalone largest lookup and reports an empty period', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            yield* seedEuroHryvniaAccounts();

            for (const args of [{}, { largest: false }, { largest: true, query: 'rent' }, { largest: true, limit: 1 }]) {
                const rejected = yield* Effect.flip(tool.run({ ...args, period: 'THIS_MONTH' }));

                expect(rejected).toHaveProperty('_tag', 'SchemaError');
            }

            const result = yield* tool.run({ largest: true, period: 'THIS_MONTH' });

            expect(result).toMatchObject({ rows: [], note: 'NO_MATCHING_TRANSACTIONS' });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('limits the rows and flags that more transactions match', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* spend(euroAccount.id, 3, 'Coffee one', juneAt(2));
            yield* spend(euroAccount.id, 4, 'Coffee two', juneAt(3));
            yield* spend(euroAccount.id, 5, 'Coffee three', juneAt(4));

            const result = yield* tool.run({ query: 'coffee', period: 'THIS_MONTH', limit: 2 });

            expect(result.rows).toHaveLength(2);
            expect(result.note).toBe('MORE_TRANSACTIONS_AVAILABLE');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when nothing matches and rejects an empty query', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;

            yield* seedFinanceSnapshotFixture();

            const empty = yield* tool.run({ query: 'zzqx', period: 'THIS_MONTH' });
            const rejected = yield* Effect.flip(tool.run({ query: '', period: 'THIS_MONTH' }));

            expect(empty.rows).toEqual([]);
            expect(empty.note).toBe('NO_MATCHING_TRANSACTIONS');
            expect(rejected).toHaveProperty('_tag', 'SchemaError');
            expect(empty.summary).toEqual([]);
        }).pipe(Effect.provide(toolLayer))
    );
});
