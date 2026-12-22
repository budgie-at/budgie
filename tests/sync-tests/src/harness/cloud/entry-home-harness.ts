import { assertStoredBalancesMatchLedger, resetTestDb, TestSeedService } from '@budgie-at/test-kit';
import { UnconsolidationService } from '@budgie/consolidation';
import { Db } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { testDb } from '../scenario/test-db';

import { pullDevice, pushDevice, readOutboxRows, refreshAllBalances } from './apply-harness';
import { bootstrapDevices, settleDevices } from './automation-harness';
import {
    AMOUNT,
    bootstrapTransferMccDevices,
    DELIVERIES,
    expectNothingPending,
    expectOnBoth,
    readBalances,
    reapplyAll,
    revertAllMerges,
    seedTransferExpense,
    seedTransferIncome
} from './concurrent-merge-harness';
import { applyOnDevice } from './reference-loop-harness';
import { countRows, queryRows } from './share-harness';

import type { FakeCloudDeliveryOptionsInterface } from './fake-cloud-delivery-options.interface';
import type { FakeCloudTransport } from './fake-cloud-transport';
import type { SyncIncomingRecordInterface, SyncWireValueType } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

export const EDITED_AMOUNT = 7_000_000;
export const ORDERS = [...DELIVERIES, { chunkSize: 1, order: 'shuffled' }] as const;
export const LIVE_PAIRS = `transactions WHERE consolidation_type = 'TRANSFER_PAIR' AND deleted_at IS NULL`;
export const ABSORBED = 'transactions WHERE consolidation_parent_transaction_id IS NOT NULL';

const recordSchema = Schema.Struct({
    recordType: Schema.String,
    recordName: Schema.String,
    zone: Schema.String,
    schemaVersion: Schema.Finite,
    encryptedFields: Schema.Record(Schema.String, Schema.Unknown)
});

let spies = 0;

export const runSql = (database: DB, text: string, params: readonly (string | number)[] = []) => database.$client.unsafe(text, [...params]);

export const byExternalId = (externalId: string) => `(SELECT id FROM transactions WHERE external_id = '${externalId}')`;

export const idOf = (database: DB, externalId: string) =>
    queryRows<{ readonly id: number }>(database, `SELECT id FROM transactions WHERE external_id = ?`, [externalId]).pipe(
        Effect.map(([row]) => row.id)
    );

export const syncIdOf = (database: DB, externalId: string) =>
    queryRows<{ readonly syncId: string }>(database, `SELECT sync_id AS syncId FROM transactions WHERE external_id = ?`, [externalId]).pipe(
        Effect.map(([row]) => row.syncId)
    );

export const pairSyncId = (database: DB) =>
    queryRows<{ readonly syncId: string }>(database, `SELECT sync_id AS syncId FROM ${LIVE_PAIRS}`).pipe(Effect.map(([row]) => row.syncId));

export const entryAmounts = (database: DB, externalId: string) =>
    queryRows<{ readonly amount: number }>(
        database,
        `SELECT amount FROM transaction_entries WHERE COALESCE(original_transaction_id, transaction_id) = ${byExternalId(externalId)}
        AND deleted_at IS NULL ORDER BY amount`
    ).pipe(Effect.map(rows => rows.map(({ amount }) => amount)));

export const editAmount = (database: DB, externalId: string, amount = EDITED_AMOUNT) =>
    runSql(
        database,
        `UPDATE transaction_entries SET amount = ${amount} WHERE COALESCE(original_transaction_id, transaction_id) = ${byExternalId(externalId)}`
    ).pipe(Effect.andThen(refreshAllBalances(database)));

export const setComment = (database: DB, externalId: string, comment = 'lunch') =>
    runSql(database, `UPDATE transactions SET comment = ? WHERE external_id = ?`, [comment, externalId]);

export const comments = (database: DB) => countRows(database, `transactions WHERE comment = 'lunch' AND deleted_at IS NULL`);

const unmergeById = (database: DB, id: number) =>
    Effect.flatMap(UnconsolidationService, service => service.unconsolidateById(id)).pipe(
        Effect.provide(UnconsolidationService.layer),
        Effect.provideService(Db, database),
        Effect.andThen(refreshAllBalances(database))
    );

export const onTransactions = <A, E>(database: DB, effect: Effect.Effect<A, E, TransactionService | Db>) =>
    effect.pipe(
        Effect.provide(TransactionService.layer),
        Effect.provideService(Db, database),
        Effect.tap(() => refreshAllBalances(database))
    );

export const removeByUser = (database: DB, externalId: string, how: 'soft' | 'hard' = 'soft') =>
    Effect.gen(function* () {
        const id = yield* idOf(database, externalId);

        if (how === 'soft') {
            yield* onTransactions(
                database,
                Effect.flatMap(TransactionService, service => service.deleteById(id))
            );
        } else {
            yield* runSql(database, `DELETE FROM transactions WHERE id = ?`, [id]);
            yield* refreshAllBalances(database);
        }
    });

export const splitEntry = (database: DB, externalId: string, amounts: readonly number[]) =>
    Effect.gen(function* () {
        const id = yield* idOf(database, externalId);
        const [entry] = yield* queryRows<{ readonly accountId: number; readonly categoryId: number | null; readonly type: string }>(
            database,
            `SELECT account_id AS accountId, category_id AS categoryId, type FROM transaction_entries
            WHERE COALESCE(original_transaction_id, transaction_id) = ?`,
            [id]
        );

        yield* runSql(database, `DELETE FROM transaction_entries WHERE COALESCE(original_transaction_id, transaction_id) = ?`, [id]);

        for (const [index, amount] of amounts.entries()) {
            yield* runSql(
                database,
                `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, category_id)
                SELECT 'split-${externalId}-${amounts.length}-${index}', sync_zone, '${entry.type}', ?, id, ?, ? FROM transactions WHERE id = ?`,
                [entry.accountId, amount * 1_000_000, entry.categoryId ?? 1, id]
            );
        }

        yield* refreshAllBalances(database);
    });

export const readRecords = (cloud: FakeCloudTransport, ...names: readonly string[]) =>
    Effect.sync(() => {
        spies += 1;

        const [{ records }] = cloud.pull(`spy-${spies}`);

        return names.map(name => {
            const found = records.find(({ record }) => Schema.decodeUnknownSync(recordSchema)(record).recordName === name);

            expect({ name, isFound: found !== undefined }).toEqual({ name, isFound: true });

            return structuredClone(found ?? records[0]);
        });
    });

export const editRecord = (
    incoming: SyncIncomingRecordInterface,
    fields: Readonly<Record<string, SyncWireValueType>>
): SyncIncomingRecordInterface => {
    const record = Schema.decodeUnknownSync(recordSchema)(incoming.record);

    return { systemFields: 'edited', record: { ...record, encryptedFields: { ...record.encryptedFields, ...fields } } };
};

export const fieldsOf = (incoming: SyncIncomingRecordInterface) => Schema.decodeUnknownSync(recordSchema)(incoming.record).encryptedFields;

export const recordNameOf = (incoming: SyncIncomingRecordInterface) => Schema.decodeUnknownSync(recordSchema)(incoming.record).recordName;

export const renameRecord = (incoming: SyncIncomingRecordInterface, recordName: string) =>
    Schema.encodeEffect(Schema.fromJsonString(recordSchema))({ ...Schema.decodeUnknownSync(recordSchema)(incoming.record), recordName });

export const deletionOf = (incoming: SyncIncomingRecordInterface) => {
    const { recordType, recordName, zone } = Schema.decodeUnknownSync(recordSchema)(incoming.record);

    return { recordType, recordName, zone };
};

export const deliver = (database: DB, records: readonly SyncIncomingRecordInterface[]) =>
    applyOnDevice(database, { records: structuredClone([...records]), deletions: [] });

const expectClean = (deviceB: DB) =>
    Effect.gen(function* () {
        yield* expectOnBoth(deviceB, readOutboxRows, []);
        yield* expectNothingPending(deviceB);
        yield* assertStoredBalancesMatchLedger(testDb);
        yield* assertStoredBalancesMatchLedger(deviceB);
    });

export const syncBothWays = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        for (const _round of [1, 2, 3, 4]) {
            yield* pushDevice(testDb, cloud);
            yield* pullDevice(deviceB, cloud, 'device-b');
            yield* pushDevice(deviceB, cloud);
            yield* pullDevice(testDb, cloud, 'device-a');
        }

        yield* expectClean(deviceB);
    });

export const converge = (deviceB: DB, cloud: FakeCloudTransport) =>
    settleDevices(testDb, deviceB, cloud).pipe(Effect.andThen(expectClean(deviceB)));

export const freshDevice = (database: DB, cloud: FakeCloudTransport, options: FakeCloudDeliveryOptionsInterface = { chunkSize: 1 }) =>
    Effect.gen(function* () {
        spies += 1;
        yield* resetTestDb(database);
        yield* pullDevice(database, cloud, `fresh-${spies}`, options);

        return { balances: yield* readBalances(database), pending: yield* countRows(database, 'sync_pending') };
    });

export const forgetUpload = (database: DB) =>
    runSql(database, `DELETE FROM sync_record WHERE record_type = 'Transaction'`).pipe(
        Effect.andThen(
            runSql(
                database,
                `INSERT OR REPLACE INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                SELECT 'Transaction', sync_zone, sync_id, 'SAVE',
                    '["comment","consolidation_parent_transaction_id","consolidation_type","title","transaction_entries","type"]'
                FROM transactions`
            )
        )
    );

export const pairOnBoth = Effect.gen(function* () {
    const devices = yield* bootstrapTransferMccDevices;

    yield* seedTransferExpense(devices);
    yield* seedTransferIncome(devices, testDb);
    yield* refreshAllBalances(testDb);
    yield* pushDevice(testDb, devices.cloud);
    yield* pullDevice(devices.deviceB, devices.cloud, 'device-b');

    return devices;
});

export const mergedOnDeviceB = Effect.gen(function* () {
    const devices = yield* pairOnBoth;
    const { deviceB, cloud } = devices;
    const [{ records: before }] = cloud.pull('before-merge');
    const expenseName = yield* syncIdOf(deviceB, 'tx-expense');
    const incomeName = yield* syncIdOf(deviceB, 'tx-income');
    const [oldExpense, oldIncome] = yield* readRecords(cloud, expenseName, incomeName);

    yield* reapplyAll(deviceB);
    yield* pushDevice(deviceB, cloud);

    const [merge, expense, income] = yield* readRecords(cloud, yield* pairSyncId(deviceB), expenseName, incomeName);
    const rest = before.filter(({ record }) => Schema.decodeUnknownSync(recordSchema)(record).recordType !== 'Transaction');

    return { ...devices, rest, merge, expense, income, oldExpense, oldIncome };
});

export const insertMerge = (
    database: DB,
    merge: { readonly syncId: string; readonly from: string; readonly to: string; readonly createdAt?: Date }
) =>
    Effect.gen(function* () {
        const { syncId, from, to, createdAt = new Date() } = merge;
        const [fromId, toId] = [from, to].map(externalId => byExternalId(externalId));
        const seconds = Math.floor(createdAt.getTime() / 1000);

        yield* runSql(
            database,
            `INSERT INTO transactions (sync_id, sync_zone, type, title, operated_at, created_at, exchange_rate, consolidation_type, from_account_id, to_account_id)
            SELECT '${syncId}', sync_zone, 'TRANSFER', 'merged', operated_at, ${seconds}, 1, 'TRANSFER_PAIR',
                from_account_id, (SELECT to_account_id FROM transactions WHERE id = ${toId}) FROM transactions WHERE id = ${fromId}`
        );

        const merged = `(SELECT id FROM transactions WHERE sync_id = '${syncId}')`;

        for (const [source, side] of [
            [fromId, 'CREDIT'],
            [toId, 'DEBIT']
        ]) {
            yield* runSql(
                database,
                `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                SELECT '${syncId}-${side}', sync_zone, type, account_id, ${merged}, amount, 1 FROM transaction_entries
                WHERE transaction_id = ${source} AND original_transaction_id IS NULL AND type = '${side}'`
            );
        }

        for (const source of [fromId, toId]) {
            yield* runSql(
                database,
                `UPDATE transaction_entries SET original_transaction_id = transaction_id, transaction_id = ${merged}
                WHERE transaction_id = ${source} AND original_transaction_id IS NULL`
            );
            yield* runSql(database, `UPDATE transactions SET consolidation_parent_transaction_id = ${merged} WHERE id = ${source}`);
        }

        yield* refreshAllBalances(database);
    });

export const absorbInPlace = (database: DB, survivor: string, source: string, type: 'REFUND' | 'MANUAL_EXPENSE_DUPLICATE') =>
    Effect.gen(function* () {
        const survivorId = byExternalId(survivor);

        yield* runSql(database, `UPDATE transactions SET consolidation_type = '${type}' WHERE id = ${survivorId}`);
        yield* runSql(
            database,
            `UPDATE transaction_entries SET original_transaction_id = transaction_id, transaction_id = ${survivorId}
            WHERE transaction_id = ${byExternalId(source)}`
        );
        yield* runSql(database, `UPDATE transactions SET consolidation_parent_transaction_id = ${survivorId} WHERE external_id = ?`, [
            source
        ]);
        yield* refreshAllBalances(database);
    });

export const unmergeSyncId = (database: DB, syncId: string) =>
    Effect.gen(function* () {
        const [{ id }] = yield* queryRows<{ readonly id: number }>(database, `SELECT id FROM transactions WHERE sync_id = ?`, [syncId]);

        yield* unmergeById(database, id);
    });

export const duplicateIncome = (database: DB, externalId: string) =>
    Effect.gen(function* () {
        const [{ id: accountId }] = yield* queryRows<{ readonly id: number }>(
            database,
            `SELECT id FROM accounts WHERE external_id = 'mono-to'`
        );

        yield* new TestSeedService(database).bankPairIncome(
            { externalId, operatedAt: new Date('2025-01-15T10:00:09Z') },
            { accountId, amount: 10_000_000 }
        );
        yield* refreshAllBalances(database);
    });

export const mergeElsewhereAfterUndoBeforeUpload = (deviceB: DB, cloud: FakeCloudTransport, delivery: FakeCloudDeliveryOptionsInterface) =>
    Effect.gen(function* () {
        yield* reapplyAll(testDb);
        yield* revertAllMerges(testDb);
        yield* forgetUpload(testDb);
        yield* reapplyAll(deviceB);
        yield* pushDevice(deviceB, cloud);
        yield* pullDevice(testDb, cloud, 'device-a', delivery);
    });

export const bootstrapOnFromAccount = <A, E, R>(seedRows: (seed: TestSeedService, accountId: number) => Effect.Effect<A, E, R>) =>
    bootstrapDevices(seed =>
        Effect.gen(function* () {
            yield* seed.accountPair();

            const [{ id }] = yield* queryRows<{ readonly id: number }>(testDb, `SELECT id FROM accounts WHERE external_id = 'mono-from'`);

            yield* seedRows(seed, id);
        })
    );

export const refundedExpenseOnBoth = (refundAmount: number) =>
    bootstrapOnFromAccount((seed, accountId) =>
        seed.refundedExpense({ accountId, expenseAmount: 50 * AMOUNT, refundAmounts: [refundAmount], title: 'StoreX' })
    );

export const refundAndOtherExpenseOnBoth = bootstrapOnFromAccount((seed, accountId) =>
    Effect.gen(function* () {
        yield* seed.refundedExpense({ accountId, expenseAmount: 50 * AMOUNT, refundAmounts: [50 * AMOUNT], title: 'StoreX' });
        yield* seed.bankPairExpense(
            { externalId: 'other-expense', operatedAt: new Date('2024-12-20T12:00:00Z') },
            { accountId, amount: 60 * AMOUNT }
        );
    })
);
