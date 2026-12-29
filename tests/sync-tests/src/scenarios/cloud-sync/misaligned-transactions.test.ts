import { HouseholdShareRepository } from '@budgie/cloud-sync';
import { Db, HOUSEHOLD_SYNC_ZONE } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, OPERATED_AT, seed, testDb } from '../../harness';

const seedPersonalExpense = Effect.gen(function* () {
    const account = yield* seed.account({ title: 'Cash' });
    const expense = yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Cafe' });

    yield* seed.rejectedGroup([expense.id]);

    return expense;
});

describe('cloud-sync/misaligned-transactions', () => {
    it.effect.each([
        { statistics: 'shipped', prepare: Effect.void },
        { statistics: 'stale one-row', prepare: testDb.$client.unsafe('ANALYZE') }
    ])('reads no ledger rows while everything is personal with $statistics statistics', ({ prepare }) =>
        Effect.gen(function* () {
            const repository = yield* HouseholdShareRepository;

            yield* seedPersonalExpense;
            yield* prepare;

            const plan = yield* explainQueryPlan(repository.findMisalignedTransactionIds);

            expect(plan.length).toBeGreaterThan(0);
            expect(plan.filter(step => /^SCAN (?!CONSTANT ROW)/u.test(step))).toEqual([]);
        }).pipe(Effect.provide(HouseholdShareRepository.layer))
    );

    it.effect.each(['accounts', 'transactions', 'transaction_entries', 'transaction_rejected_groups'])(
        'finds a transaction when only its row in %s has another zone',
        tableName =>
            Effect.gen(function* () {
                const repository = yield* HouseholdShareRepository;
                const expense = yield* seedPersonalExpense;

                yield* testDb.$client.unsafe(`UPDATE ${tableName} SET sync_zone = ?`, [HOUSEHOLD_SYNC_ZONE]);

                expect(yield* repository.findMisalignedTransactionIds).toEqual([expense.id]);
            }).pipe(Effect.provide(HouseholdShareRepository.layer), Effect.provideService(Db, testDb))
    );
});
