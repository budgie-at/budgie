import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    ABSORBED,
    absorbInPlace,
    AMOUNT,
    applyOnDevice,
    bootstrapTransferMccDevices,
    byExternalId,
    countRows,
    deletionOf,
    deliver,
    editRecord,
    expectOnBoth,
    freshDevice,
    idOf,
    LIVE_PAIRS,
    mergeRefundByHand,
    refundedExpenseOnBoth,
    onDevice,
    ORDERS,
    pullDevice,
    pushDevice,
    queryRows,
    readBalances,
    readOutboxRows,
    readRecords,
    reapplyAll,
    recordNameOf,
    refreshAllBalances,
    refreshAndSettle,
    revertAllMerges,
    runSql,
    seedTransferExpense,
    seedTransferIncome,
    syncBothWays,
    syncIdOf,
    testDb
} from '../../harness';

import type { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import type { DB } from '@budgie/contracts';

const ROWS = ['merge', 'source', 'both'] as const;
const TOUCHED = {
    merge: 'consolidation_type IS NOT NULL OR id IN (SELECT consolidation_parent_transaction_id FROM transactions)',
    source: 'consolidation_parent_transaction_id IS NOT NULL',
    both: '1 = 1'
};

const visibleBalances = (database: DB) =>
    queryRows<{ readonly total: number }>(
        database,
        `SELECT SUM(CASE WHEN e.type = 'DEBIT' THEN e.amount ELSE -e.amount END) AS total
        FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id
        WHERE t.deleted_at IS NULL AND t.consolidation_parent_transaction_id IS NULL AND e.deleted_at IS NULL
            AND (e.original_transaction_id IS NULL OR t.consolidation_type = 'REFUND')
        GROUP BY e.account_id ORDER BY total`
    ).pipe(Effect.map(rows => rows.map(({ total }) => total)));

const touch = (database: DB, cloud: FakeCloudTransport, where: string) =>
    Effect.gen(function* () {
        const names = yield* queryRows<{ readonly syncId: string }>(database, `SELECT sync_id AS syncId FROM transactions WHERE ${where}`);
        const records = yield* readRecords(cloud, ...names.map(({ syncId }) => syncId));

        for (const record of records) {
            yield* deliver(database, [editRecord(record, { comment: 'touched' })]);
        }

        expect(yield* countRows(database, `transactions WHERE comment = 'touched'`)).toBe(names.length);
        yield* assertStoredBalancesMatchLedger(database);
    });

const localPair = Effect.gen(function* () {
    const devices = yield* bootstrapTransferMccDevices;

    yield* seedTransferExpense(devices);
    yield* seedTransferIncome(devices, testDb);
    yield* refreshAllBalances(testDb);
    yield* reapplyAll(testDb);

    return devices;
});

const duplicate = Effect.gen(function* () {
    const devices = yield* bootstrapTransferMccDevices;

    yield* seedTransferExpense(devices);
    yield* seedTransferIncome(devices, testDb);
    yield* runSql(
        testDb,
        `UPDATE transactions SET type = 'EXPENSE', external_id = 'capture', external_source = NULL WHERE external_id = 'tx-income'`
    );
    yield* runSql(
        testDb,
        `UPDATE transaction_entries SET type = 'CREDIT',
            account_id = (SELECT account_id FROM transaction_entries WHERE transaction_id = ${byExternalId('tx-expense')})
        WHERE transaction_id = ${byExternalId('capture')}`
    );
    yield* absorbInPlace(testDb, 'tx-expense', 'capture', 'MANUAL_EXPENSE_DUPLICATE');

    return devices;
});

const OWN_ENTRY_ON_SOURCE =
    'UPDATE transaction_entries SET transaction_id = original_transaction_id, original_transaction_id = NULL WHERE original_transaction_id IS NOT NULL';

const shapes = {
    'own entry left on the source': localPair.pipe(Effect.tap(() => runSql(testDb, OWN_ENTRY_ON_SOURCE))),
    'own entry left next to its copy': localPair.pipe(
        Effect.tap(() =>
            runSql(
                testDb,
                `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                SELECT 'left-' || id, sync_zone, type, account_id, original_transaction_id, amount, exchange_rate
                FROM transaction_entries WHERE original_transaction_id IS NOT NULL`
            )
        )
    ),
    'transfer without a type': localPair.pipe(Effect.tap(() => runSql(testDb, 'UPDATE transactions SET consolidation_type = NULL'))),
    'duplicate without a type': duplicate.pipe(Effect.tap(() => runSql(testDb, 'UPDATE transactions SET consolidation_type = NULL')))
};
const shapeNames = [
    'own entry left on the source',
    'own entry left next to its copy',
    'transfer without a type',
    'duplicate without a type'
] as const;

const upload = (cloud: FakeCloudTransport) => refreshAllBalances(testDb).pipe(Effect.andThen(pushDevice(testDb, cloud)));

const refundByHand = refundedExpenseOnBoth(20 * AMOUNT).pipe(Effect.tap(() => mergeRefundByHand(testDb)));

const household = (side: 'expense' | 'income') =>
    Effect.gen(function* () {
        const devices = yield* localPair;
        const [externalId, account] = side === 'income' ? ['tx-income', 'mono-to'] : ['tx-expense', 'mono-from'];

        yield* runSql(testDb, `UPDATE accounts SET sync_zone = 'household' WHERE external_id = ?`, [account]);
        yield* runSql(testDb, `UPDATE transactions SET sync_zone = 'household' WHERE external_id = ?`, [externalId]);
        yield* runSql(testDb, 'UPDATE transaction_entries SET sync_zone = (SELECT sync_zone FROM accounts WHERE id = account_id)');
        yield* runSql(testDb, 'DELETE FROM sync_outbox');
        yield* runSql(testDb, `DELETE FROM sync_record WHERE record_type = 'Account'`);
        yield* runSql(
            testDb,
            `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
            SELECT 'Account', sync_zone, sync_id, 'SAVE', '[]' FROM accounts
            UNION ALL SELECT 'Transaction', sync_zone, sync_id, 'SAVE', '[]' FROM transactions`
        );
        yield* upload(devices.cloud);
        expect(yield* countRows(testDb, `sync_record WHERE record_type = 'TransactionLeg'`)).toBe(1);

        return { ...devices, side: externalId, other: side === 'income' ? 'tx-expense' : 'tx-income' };
    });

const merged = (database: DB) =>
    Effect.all({
        balances: readBalances(database),
        merges: countRows(database, LIVE_PAIRS),
        pending: countRows(database, 'sync_pending')
    });

const acrossZones = ORDERS.flatMap(delivery => (['income', 'expense'] as const).map(side => ({ delivery, side })));

describe('cloud-sync/entry homes of old data and across zones', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('shapes', it => {
        it.effect.each(shapeNames.flatMap(shape => ROWS.map(row => ({ shape, row }))))(
            'keeps the total when an old row is touched %o',
            ({ shape, row }) =>
                Effect.gen(function* () {
                    const { cloud, deviceB } = yield* shapes[shape];

                    yield* upload(cloud);

                    const before = yield* visibleBalances(testDb);

                    yield* touch(testDb, cloud, TOUCHED[row]);
                    expect(yield* visibleBalances(testDb)).toEqual(before);
                    yield* pushDevice(testDb, cloud);
                    yield* pullDevice(testDb, cloud, 'device-a');
                    expect(yield* visibleBalances(testDb)).toEqual(before);
                    expect(yield* readOutboxRows(testDb)).toEqual([]);
                    yield* pullDevice(deviceB, cloud, 'device-b', { chunkSize: 1 });
                    expect(yield* visibleBalances(deviceB)).toEqual(before);
                    yield* assertStoredBalancesMatchLedger(deviceB);
                })
        );

        it.effect.each(shapeNames)('leaves an untouched old row as it is: %s', shape =>
            Effect.gen(function* () {
                const { cloud } = yield* shapes[shape];
                const entries = queryRows(
                    testDb,
                    'SELECT id, transaction_id, original_transaction_id, amount FROM transaction_entries ORDER BY id'
                );

                yield* upload(cloud);

                const before = yield* entries;
                const [batch] = cloud.pull('spy-untouched');
                const [account] = batch.records.filter(record => deletionOf(record).recordType === 'Account');

                yield* deliver(testDb, [editRecord(account, { title: 'renamed' })]);
                yield* onDevice(
                    testDb,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                expect(yield* entries).toEqual(before);
                expect(yield* readOutboxRows(testDb)).toEqual([]);
            })
        );

        it.effect.each(
            ROWS.flatMap(row =>
                [
                    { damage: 'the expense lost its type', sql: 'UPDATE transactions SET consolidation_type = NULL' },
                    { damage: 'the refund entry stayed on its source', sql: OWN_ENTRY_ON_SOURCE }
                ].map(each => ({ ...each, row }))
            )
        )('restores the refund money once an old refund is touched: $row, $damage', ({ row, sql }) =>
            Effect.gen(function* () {
                const { cloud, deviceB } = yield* refundByHand;

                yield* runSql(testDb, sql);
                yield* upload(cloud);
                expect(yield* visibleBalances(testDb)).toEqual([-50 * AMOUNT]);
                yield* touch(testDb, cloud, TOUCHED[row]);
                expect(yield* visibleBalances(testDb)).toEqual([-30 * AMOUNT]);
                yield* refreshAndSettle(deviceB, cloud);
                expect(yield* visibleBalances(deviceB)).toEqual([-30 * AMOUNT]);
                expect(yield* readOutboxRows(testDb)).toEqual([]);
            })
        );

        it.effect.each([...ROWS, 'income leaves', 'income deleted'] as const)(
            'keeps a typed transfer that an old version merged in place: %s',
            row =>
                Effect.gen(function* () {
                    const devices = yield* bootstrapTransferMccDevices;
                    const { deviceB, cloud } = devices;

                    yield* seedTransferExpense(devices);
                    yield* seedTransferIncome(devices, testDb);

                    const transfer = yield* idOf(testDb, 'tx-expense');
                    const income = yield* idOf(testDb, 'tx-income');
                    const fromId = yield* devices.accountIdOf(testDb, 'mono-from');
                    const toId = yield* devices.accountIdOf(testDb, 'mono-to');

                    yield* runSql(
                        testDb,
                        `UPDATE transactions SET type = 'TRANSFER', created_at = unixepoch('2026-07-10'), external_id = NULL,
                            external_source = NULL, from_account_id = ?, to_account_id = ?, consolidation_type = 'TRANSFER_PAIR' WHERE id = ?`,
                        [fromId, toId, transfer]
                    );
                    yield* runSql(testDb, 'UPDATE transaction_entries SET external_id = NULL WHERE transaction_id = ?', [transfer]);
                    yield* runSql(
                        testDb,
                        `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                        SELECT 'legacy-to', sync_zone, 'DEBIT', ?, id, ?, 1 FROM transactions WHERE id = ?`,
                        [toId, AMOUNT, transfer]
                    );
                    yield* runSql(testDb, 'UPDATE transactions SET consolidation_parent_transaction_id = ? WHERE id = ?', [
                        transfer,
                        income
                    ]);
                    yield* runSql(
                        testDb,
                        'UPDATE transaction_entries SET transaction_id = ?, original_transaction_id = ? WHERE transaction_id = ?',
                        [transfer, income, income]
                    );
                    yield* upload(cloud);
                    yield* pullDevice(deviceB, cloud, 'device-b', { chunkSize: 1 });
                    yield* refreshAllBalances(deviceB);
                    expect(yield* visibleBalances(deviceB)).toEqual([-AMOUNT, AMOUNT]);

                    if (row !== 'income leaves' && row !== 'income deleted') {
                        yield* touch(testDb, cloud, TOUCHED[row]);
                        expect(yield* visibleBalances(testDb)).toEqual([-AMOUNT, AMOUNT]);
                        expect(yield* countRows(testDb, LIVE_PAIRS)).toBe(1);

                        return;
                    }

                    const absorbed = `original_transaction_id = ${byExternalId('tx-income')}`;

                    if (row === 'income leaves') {
                        yield* runSql(
                            deviceB,
                            `UPDATE transaction_entries SET transaction_id = original_transaction_id, original_transaction_id = NULL
                            WHERE ${absorbed}`
                        );
                        yield* runSql(
                            deviceB,
                            `UPDATE transactions SET consolidation_parent_transaction_id = NULL WHERE external_id = 'tx-income'`
                        );
                    } else {
                        yield* runSql(deviceB, `DELETE FROM transaction_entries WHERE ${absorbed}`);
                        yield* runSql(deviceB, `DELETE FROM transactions WHERE external_id = 'tx-income'`);
                    }

                    yield* refreshAllBalances(deviceB);
                    yield* pushDevice(deviceB, cloud);
                    yield* pullDevice(testDb, cloud, 'device-a');

                    const expected = row === 'income leaves' ? [-AMOUNT, 2 * AMOUNT] : [-AMOUNT, AMOUNT];

                    expect(yield* visibleBalances(testDb)).toEqual(expected);
                    expect(yield* countRows(testDb, `transactions WHERE type = 'TRANSFER' AND deleted_at IS NULL`)).toBe(1);
                    expect(yield* countRows(testDb, LIVE_PAIRS)).toBe(0);
                    yield* syncBothWays(deviceB, cloud);
                    expect(yield* visibleBalances(deviceB)).toEqual(expected);
                    yield* resetTestDb(deviceB);
                    yield* pullDevice(deviceB, cloud, 'device-c', { chunkSize: 1 });
                    expect(yield* visibleBalances(deviceB)).toEqual(expected);
                })
        );

        it.effect.each(acrossZones)('applies and settles a merge across zones in any order %o', ({ delivery, side }) =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* household(side);

                yield* resetTestDb(deviceB);

                for (const batch of cloud.pull('device-b', delivery)) {
                    yield* applyOnDevice(deviceB, batch);
                    yield* assertStoredBalancesMatchLedger(deviceB);
                    expect(yield* readOutboxRows(deviceB)).toEqual([]);
                }

                expect(yield* merged(deviceB)).toEqual({ balances: [-AMOUNT, AMOUNT], merges: 1, pending: 0 });
                yield* syncBothWays(deviceB, cloud);
                yield* expectOnBoth(deviceB, merged, { balances: [-AMOUNT, AMOUNT], merges: 1, pending: 0 });
            })
        );

        it.effect.each(acrossZones)('returns both sides when a merge across zones is undone %o', ({ delivery, side }) =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* household(side);
                const separate = { balances: [-AMOUNT, AMOUNT], merges: 0, pending: 0 };

                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* revertAllMerges(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);

                expect(yield* merged(deviceB)).toEqual(separate);
                yield* syncBothWays(deviceB, cloud);
                yield* freshDevice(deviceB, cloud, delivery);
                expect(yield* merged(deviceB)).toEqual(separate);
                expect(yield* countRows(deviceB, ABSORBED)).toBe(0);
            })
        );

        it.effect.each([true, false])('finds the waiting merge of a source in the other zone, household side first %s', sideFirst =>
            Effect.gen(function* () {
                const { deviceB, cloud, side, other } = yield* household('income');
                const [batch] = cloud.pull('spy-zones');
                const names = [yield* syncIdOf(testDb, sideFirst ? side : other), yield* syncIdOf(testDb, sideFirst ? other : side)];
                const step = (keep: (name: string) => boolean) =>
                    deliver(
                        deviceB,
                        batch.records.filter(record => keep(recordNameOf(record)))
                    );

                yield* resetTestDb(deviceB);
                yield* step(name => !names.includes(name));
                yield* step(name => name === names[0]);
                expect((yield* readBalances(deviceB)).length).toBe(1);
                yield* step(name => name === names[1]);

                expect(yield* merged(deviceB)).toEqual({ balances: [-AMOUNT, AMOUNT], merges: 1, pending: 0 });
                expect(yield* readOutboxRows(deviceB)).toEqual([]);
            })
        );
    });
});
