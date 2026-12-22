import { assertStoredBalancesMatchLedger, TestSeedService } from '@budgie-at/test-kit';
import { UnconsolidationService } from '@budgie/consolidation';
import { Db, ExternalSourceEnum, PRECISION } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { testDb } from '../scenario/test-db';
import { TestLayer } from '../scenario/test-runtime';

import { pushDevice, refreshAllBalances } from './apply-harness';
import {
    bootstrapDevices,
    bootstrapMonoDevices,
    expectSettled,
    firstAccountIdOf,
    pullWithAutomation,
    reapplyAutomation,
    reapplyOnBoth,
    refreshAndSettle,
    settleDevices,
    syncIdsOf
} from './automation-harness';
import { OPERATED_AT } from './cloud-fixtures';
import { queryRows } from './share-harness';

import type { FakeCloudDeliveryOptionsInterface } from './fake-cloud-delivery-options.interface';
import type { FakeCloudTransport } from './fake-cloud-transport';
import type { DB } from '@budgie/contracts';

export const AMOUNT = 10 * PRECISION;

export const DELIVERIES = [{}, { chunkSize: 1, order: 'upload' }, { chunkSize: 1, order: 'reverse' }] as const;

export const pullBeforePush = (cloud: FakeCloudTransport, delivery: FakeCloudDeliveryOptionsInterface) =>
    pullWithAutomation(testDb, cloud, 'device-a', delivery, assertStoredBalancesMatchLedger(testDb));

export const readBalances = (database: DB) =>
    queryRows<{ readonly amount: number }>(
        database,
        `SELECT b.amount AS amount FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id
        WHERE b.amount <> 0 ORDER BY b.amount`
    ).pipe(Effect.map(rows => rows.map(({ amount }) => amount)));

export const readLiveTransactions = (database: DB) =>
    queryRows<{
        readonly externalId: string | null;
        readonly consolidationType: string | null;
        readonly isAbsorbed: number;
        readonly entryCount: number;
    }>(
        database,
        `SELECT t.external_id AS externalId, t.consolidation_type AS consolidationType,
            t.consolidation_parent_transaction_id IS NOT NULL AS isAbsorbed,
            (SELECT COUNT(*) FROM transaction_entries e WHERE e.transaction_id = t.id AND e.deleted_at IS NULL) AS entryCount
        FROM transactions t WHERE t.deleted_at IS NULL ORDER BY t.external_id, t.consolidation_type`
    );

export const standalone = (externalId: string | null) => ({ externalId, consolidationType: null, isAbsorbed: 0, entryCount: 1 });

export const expectOnBoth = <A>(deviceB: DB, read: (database: DB) => Effect.Effect<A, unknown>, expected: A) =>
    Effect.gen(function* () {
        expect({ deviceA: yield* read(testDb), deviceB: yield* read(deviceB) }).toEqual({ deviceA: expected, deviceB: expected });
    });

export const expectNothingPending = (deviceB: DB) =>
    expectOnBoth(deviceB, database => queryRows(database, `SELECT sync_id FROM sync_pending`), []);

export const reapplyAll = (database: DB) =>
    Effect.flatMap(syncIdsOf(database, 'transactions'), syncIds => reapplyAutomation(database, syncIds));

export const separateOnDeviceA = Effect.gen(function* () {
    const [{ id }] = yield* queryRows<{ readonly id: number }>(
        testDb,
        `SELECT id FROM transactions WHERE deleted_at IS NULL AND consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL`
    );

    yield* Effect.flatMap(TransactionService, service => service.revertConsolidationByUser(id)).pipe(Effect.provide(TestLayer));
});

export const mergeDuplicateCaptureOnBoth = Effect.gen(function* () {
    const devices = yield* bootstrapMonoDevices;
    const { deviceB, cloud } = devices;
    const seed = new TestSeedService(testDb);
    const accountId = yield* firstAccountIdOf(testDb);

    yield* seed.bankPairExpense({ externalId: 'bank-coffee', operatedAt: OPERATED_AT }, { accountId, amount: AMOUNT });
    yield* seed.manualExpense({
        accountId,
        amount: AMOUNT,
        operatedAt: new Date(OPERATED_AT.getTime() + 60_000),
        title: 'Coffee Shop',
        externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
    });
    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b');
    yield* reapplyOnBoth(deviceB);

    return devices;
});

export const mergeRefundOnBoth = Effect.gen(function* () {
    const devices = yield* bootstrapDevices(seed => seed.accountPair());
    const { deviceB, cloud } = devices;
    const [{ id: accountId }] = yield* queryRows<{ readonly id: number }>(
        testDb,
        `SELECT id FROM accounts WHERE external_id = 'mono-from'`
    );

    yield* new TestSeedService(testDb).refundedExpense({
        accountId,
        expenseAmount: 50 * AMOUNT,
        refundAmounts: [50 * AMOUNT],
        title: 'StoreX'
    });
    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b');
    yield* reapplyOnBoth(deviceB);

    return devices;
});

export const separateOnDeviceAThenPullOnB = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        yield* settleDevices(testDb, deviceB, cloud);
        yield* separateOnDeviceA;
        yield* pushDevice(testDb, cloud);
        yield* pullWithAutomation(deviceB, cloud, 'device-b');
    });

export const bootstrapTransferMccDevices = Effect.gen(function* () {
    const devices = yield* bootstrapDevices(seed => seed.accountPair());
    const [{ id: mccCategoryId }] = yield* queryRows<{ readonly id: number }>(testDb, `SELECT id FROM mcc_categories WHERE mcc = '4829'`);
    const accountIdOf = (database: DB, externalId: string) =>
        queryRows<{ readonly id: number }>(database, `SELECT id FROM accounts WHERE external_id = ?`, [externalId]).pipe(
            Effect.map(([account]) => account.id)
        );

    return { ...devices, mccCategoryId, accountIdOf };
});

export const seedTransferExpense = (devices: Effect.Success<typeof bootstrapTransferMccDevices>) =>
    Effect.gen(function* () {
        const accountId = yield* devices.accountIdOf(testDb, 'mono-from');

        yield* new TestSeedService(testDb).bankPairExpense(
            { externalId: 'tx-expense', operatedAt: OPERATED_AT },
            { accountId, amount: AMOUNT, mccCategoryId: devices.mccCategoryId }
        );
    });

export const seedTransferIncome = (devices: Effect.Success<typeof bootstrapTransferMccDevices>, database: DB) =>
    Effect.gen(function* () {
        const accountId = yield* devices.accountIdOf(database, 'mono-to');

        yield* new TestSeedService(database).bankPairIncome(
            { externalId: 'tx-income', operatedAt: new Date(OPERATED_AT.getTime() + 5_000) },
            { accountId, amount: AMOUNT, mccCategoryId: devices.mccCategoryId }
        );
    });

export const expectSettledSeparateTransfer = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        const rounds = yield* settleDevices(testDb, deviceB, cloud);

        yield* expectOnBoth(deviceB, readBalances, [-AMOUNT, AMOUNT]);
        yield* expectOnBoth(deviceB, readLiveTransactions, [standalone('tx-expense'), standalone('tx-income')]);
        yield* expectSettled(deviceB, rounds, 4);
        yield* expectNothingPending(deviceB);
    });

export const seedNewIncomeOnDeviceB = Effect.gen(function* () {
    const devices = yield* bootstrapTransferMccDevices;
    const { deviceB, cloud } = devices;

    yield* seedTransferExpense(devices);
    yield* refreshAllBalances(testDb);
    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b');
    yield* seedTransferIncome(devices, deviceB);
    yield* refreshAllBalances(deviceB);

    return devices;
});

export const pushNewIncomeMergeFromDeviceB = seedNewIncomeOnDeviceB.pipe(
    Effect.tap(({ deviceB, cloud }) => Effect.andThen(reapplyAll(deviceB), pushDevice(deviceB, cloud)))
);

export const mergeNewIncomeOnDeviceB = pushNewIncomeMergeFromDeviceB.pipe(
    Effect.tap(({ cloud }) => pullWithAutomation(testDb, cloud, 'device-a'))
);

export const revertOnDeviceB = (deviceB: DB) =>
    Effect.gen(function* () {
        const [{ id }] = yield* queryRows<{ readonly id: number }>(
            deviceB,
            `SELECT id FROM transactions WHERE consolidation_type IS NOT NULL`
        );

        yield* Effect.flatMap(UnconsolidationService, service => service.revertByUser(id)).pipe(
            Effect.provide(UnconsolidationService.layer),
            Effect.provideService(Db, deviceB)
        );
        yield* refreshAllBalances(deviceB);
    });

export const mirrorMarketData = (deviceB: DB) =>
    Effect.gen(function* () {
        const rates = yield* queryRows<{ readonly source: string; readonly base: string; readonly quote: string; readonly rate: number }>(
            testDb,
            `SELECT r.source AS source, b.code AS base, q.code AS quote, r.rate AS rate FROM exchange_rates r
            INNER JOIN instruments b ON b.id = r.base_instrument_id INNER JOIN instruments q ON q.id = r.quote_instrument_id`
        );

        for (const { source, base, quote, rate } of rates) {
            yield* deviceB.$client.unsafe(
                `INSERT INTO exchange_rates (source, base_instrument_id, quote_instrument_id, rate)
                SELECT ?, b.id, q.id, ? FROM instruments b, instruments q WHERE b.code = ? AND q.code = ?`,
                [source, rate, base, quote]
            );
        }

        yield* deviceB.$client.unsafe(`UPDATE settings SET default_instrument_id = (SELECT id FROM instruments WHERE code = 'USD')`);
    });

const revertMerge = (database: DB, id: number) =>
    Effect.flatMap(UnconsolidationService, service => service.revertByUser(id)).pipe(
        Effect.provide(UnconsolidationService.layer),
        Effect.provideService(Db, database),
        Effect.andThen(refreshAllBalances(database))
    );

export const revertCanonicalMergeOf = (database: DB, externalId: string) =>
    Effect.gen(function* () {
        const [{ id }] = yield* queryRows<{ readonly id: number }>(database, `SELECT id FROM transactions WHERE external_id = ?`, [
            externalId
        ]);

        yield* revertMerge(database, id);
    });

export const revertMergeOf = (database: DB, externalId: string) =>
    Effect.gen(function* () {
        const [{ id }] = yield* queryRows<{ readonly id: number }>(
            database,
            `SELECT e.transaction_id AS id FROM transaction_entries e
            INNER JOIN transactions source ON source.id = e.original_transaction_id WHERE source.external_id = ?`,
            [externalId]
        );

        yield* revertMerge(database, id);
    });

export const revertAllMerges = (database: DB) =>
    Effect.gen(function* () {
        const merges = yield* queryRows<{ readonly id: number }>(
            database,
            `SELECT id FROM transactions WHERE consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL AND deleted_at IS NULL`
        );

        for (const { id } of merges) {
            yield* revertMerge(database, id);
        }
    });

export const pullOnDeviceB = (deviceB: DB, cloud: FakeCloudTransport, delivery: FakeCloudDeliveryOptionsInterface) =>
    pullWithAutomation(deviceB, cloud, 'device-b', delivery, assertStoredBalancesMatchLedger(deviceB));

export const settleAndExpectNothingLeft = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        const rounds = yield* refreshAndSettle(deviceB, cloud);

        yield* expectSettled(deviceB, rounds, 4);
        yield* expectNothingPending(deviceB);
    });
