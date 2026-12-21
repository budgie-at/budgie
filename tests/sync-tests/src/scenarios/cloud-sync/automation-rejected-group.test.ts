import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    testDb,
    bootstrapDevices,
    expectSettled,
    pullWithAutomation,
    pushDevice,
    reapplyAutomation,
    reapplyOnBoth,
    refreshAndSettle,
    syncIdsOf,
    TestLayer,
    OPERATED_AT
} from '../../harness';

import type { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import type { DB } from '@budgie/contracts';

const AMOUNT = 10_000_000;

const canonicalIdsOf = (database: DB) =>
    database.$client
        .unsafe<{ readonly id: number }>(
            `SELECT id FROM transactions WHERE deleted_at IS NULL AND consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL`
        )
        .pipe(Effect.map(rows => rows.map(({ id }) => id)));

const expectSeparated = (database: DB) =>
    Effect.gen(function* () {
        expect(yield* canonicalIdsOf(database)).toEqual([]);
        expect(
            yield* database.$client.unsafe<{ readonly count: number }>(
                `SELECT COUNT(*) AS count FROM transactions WHERE deleted_at IS NULL AND consolidation_parent_transaction_id IS NULL AND consolidation_type IS NULL`
            )
        ).toEqual([{ count: 2 }]);
        expect(
            yield* database.$client.unsafe<{ readonly count: number }>(`SELECT COUNT(*) AS count FROM transaction_rejected_groups`)
        ).toEqual([{ count: 2 }]);
    });

const mergeOnBothThenSeparateOnA = Effect.gen(function* () {
    const { deviceB, cloud } = yield* bootstrapDevices(seed => seed.accountPair());
    const seedA = new TestSeedService(testDb);
    const [{ id: transferMccId }] = yield* testDb.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM mcc_categories WHERE mcc = '4829'`
    );
    const [fromAccount, toAccount] = yield* testDb.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM accounts WHERE external_id IN ('mono-from', 'mono-to') ORDER BY external_id`
    );

    yield* seedA.bankPairExpense(
        { externalId: 'tx-expense', operatedAt: OPERATED_AT },
        { accountId: fromAccount.id, amount: AMOUNT, mccCategoryId: transferMccId }
    );
    yield* seedA.bankPairIncome(
        { externalId: 'tx-income', operatedAt: new Date(OPERATED_AT.getTime() + 5_000) },
        { accountId: toAccount.id, amount: AMOUNT, mccCategoryId: transferMccId }
    );
    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b');
    yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));
    yield* reapplyAutomation(testDb, yield* syncIdsOf(testDb, 'transactions'));

    expect(yield* canonicalIdsOf(deviceB)).toHaveLength(1);

    const [canonicalId] = yield* canonicalIdsOf(testDb);

    yield* Effect.flatMap(TransactionService, service => service.revertConsolidationByUser(canonicalId)).pipe(Effect.provide(TestLayer));

    return { deviceB, cloud };
});

const expectConverged = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        const rounds = yield* refreshAndSettle(deviceB, cloud);

        yield* expectSeparated(testDb);
        yield* expectSeparated(deviceB);
        yield* expectSettled(deviceB, rounds, 4);
        yield* reapplyOnBoth(deviceB);
        yield* expectSeparated(testDb);
        yield* expectSeparated(deviceB);
    });

describe('cloud-sync/automation-rejected-group', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('separates an automatic merge on the other device once the separated group arrives', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b');

                yield* expectSeparated(deviceB);
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect('separates again on the separating device when the other device uploads its merge first', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a');

                yield* expectSeparated(testDb);
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect('converges on separate transactions when the merge and the separation upload concurrently', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* expectConverged(deviceB, cloud);
            })
        );
    });
});
