import { FindTransactionsTool } from '@app/finance-chat/tool/find-transactions-tool.service';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    juneAt,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(FindTransactionsTool.layer);

describe('FIND_TRANSACTIONS tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('finds a transaction by title with its category and no base amount in the base currency', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ query: 'silpo', period: 'THIS_MONTH' });

            expect(toFieldRecord(result.summary)).toEqual({ matches: '1' });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { date: '2026-06-05', type: 'expense', title: 'Silpo', category: 'Food', amount: '€120.00' }
            ]);
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-15');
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
                    category: 'Food',
                    amount: `${hryvnia.symbol}500.00`,
                    inBase: '€10.00'
                }
            ]);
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
            expect(toFieldRecord(result.summary)).toEqual({ matches: '2' });
            expect(result.note).toContain('More transactions match');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when nothing matches and rejects an empty query', () =>
        Effect.gen(function* () {
            const tool = yield* FindTransactionsTool;
            yield* seedFinanceSnapshotFixture();

            const empty = yield* tool.run({ query: 'zzqx', period: 'THIS_MONTH' });
            const rejected = yield* Effect.flip(tool.run({ query: '', period: 'THIS_MONTH' }));

            expect(toFieldRecord(empty.summary)).toEqual({ matches: '0' });
            expect(empty.rows).toEqual([]);
            expect(empty.note).toContain('Nothing was found');
            expect(rejected._tag).toBe('SchemaError');
        }).pipe(Effect.provide(toolLayer))
    );
});
