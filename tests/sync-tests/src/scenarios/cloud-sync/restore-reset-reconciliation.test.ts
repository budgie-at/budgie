import { TestSeedService, assertStoredBalancesMatchLedger, buildTestDb, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { syncAccountBalanceRefresherLayer, SyncApplyService, SyncRestoreReconciliationService } from '@budgie/cloud-sync';
import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncResetRepository, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import {
    FakeCloudTransport,
    testDb,
    deviceLayer,
    onDevice,
    pullDevice,
    pushDevice,
    readOutboxRows,
    queryRows,
    shareAccount,
    refreshAllBalances,
    OPERATED_AT
} from '../../harness';
import { joinHousehold } from '../../harness/cloud/share-harness';

import type { DB, DbError } from '@budgie/contracts';

const reconciliationLayer = Layer.mergeAll(
    deviceLayer,
    SyncResetRepository.layer,
    SyncRestoreReconciliationService.layer.pipe(Layer.provide(SyncApplyService.layer.pipe(Layer.provide(syncAccountBalanceRefresherLayer))))
);

const onRestoredDevice = <A, E>(
    database: DB,
    effect: Effect.Effect<A, E, Db | SyncApplyService | SyncRestoreReconciliationService | SyncResetRepository>
) => effect.pipe(Effect.provide(reconciliationLayer), Effect.provideService(Db, database));

const readTitles = (database: DB) =>
    database.$client
        .unsafe<{ readonly title: string }>(`SELECT title FROM transactions WHERE deleted_at IS NULL ORDER BY title`)
        .pipe(Effect.map(rows => rows.map(({ title }) => title)));

const readOutbox = (database: DB) =>
    readOutboxRows(database).pipe(Effect.map(rows => rows.filter(({ recordType }) => recordType !== 'Category')));

const readSyncId = (database: DB, title: string) =>
    database.$client
        .unsafe<{ readonly syncId: string }>(`SELECT sync_id AS syncId FROM transactions WHERE title = ?`, [title])
        .pipe(Effect.map(([row]) => row.syncId));

const fullFetch = (database: DB, cloud: FakeCloudTransport, deviceId: string) =>
    onDevice(
        database,
        Effect.gen(function* () {
            const applyService = yield* SyncApplyService;

            for (const batch of cloud.pull(deviceId)) {
                yield* applyService.apply({ records: batch.records, deletions: [] });
            }
        })
    );

const reconcile = (restored: DB, inventory: ReadonlySet<string>, fetch: Effect.Effect<void, DbError>) =>
    onRestoredDevice(
        restored,
        Effect.gen(function* () {
            const reconciliation = yield* SyncRestoreReconciliationService;

            yield* reconciliation.prepare(true);
            yield* fetch;

            return yield* reconciliation.complete(PERSONAL_SYNC_ZONE, inventory);
        })
    );

const restoreAndReconcile = (restored: DB, cloud: FakeCloudTransport) =>
    reconcile(restored, cloud.inventory(PERSONAL_SYNC_ZONE), fullFetch(restored, cloud, 'device-restored'));

const reconcileWithoutFetch = (restored: DB, inventory: ReadonlySet<string>) => reconcile(restored, inventory, Effect.void);

const acquireRestoredDevice = Effect.promise(() => buildTestDb(null));

const setupBackup = Effect.gen(function* () {
    const preRestore = yield* Db;
    const restored = yield* acquireRestoredDevice;
    const cloud = new FakeCloudTransport();
    const seed = new TestSeedService(testDb);

    yield* resetTestDb(preRestore);
    yield* resetTestDb(restored);

    const account = yield* seed.account({ title: 'Cash' });

    yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Cafe' });
    yield* seed.manualExpense({ accountId: account.id, amount: 7_000_000, operatedAt: OPERATED_AT, title: 'Lunch' });
    yield* refreshAllBalances(testDb);
    yield* pushDevice(testDb, cloud);
    yield* pullDevice(preRestore, cloud, 'device-b');
    yield* pullDevice(restored, cloud, 'device-backup');

    return { preRestore, restored, cloud, seed, account };
});

describe('cloud-sync/restore-reset reconciliation', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('restored backup against a newer zone', it => {
        it.effect('keeps a transaction deleted elsewhere deleted after restoring an older backup', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;
                const cafeSyncId = yield* readSyncId(testDb, 'Cafe');

                yield* testDb.$client.unsafe(
                    `DELETE FROM transaction_entries WHERE transaction_id = (SELECT id FROM transactions WHERE sync_id = ?)`,
                    [cafeSyncId]
                );
                yield* testDb.$client.unsafe(`DELETE FROM transactions WHERE sync_id = ?`, [cafeSyncId]);
                yield* refreshAllBalances(testDb);
                cloud.remove('Transaction', PERSONAL_SYNC_ZONE, cafeSyncId);

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);

                const results = yield* restoreAndReconcile(restored, cloud);

                expect(results.flatMap(result => result.deleted['Transaction'] ?? [])).toEqual([cafeSyncId]);
                expect(yield* readTitles(restored)).toEqual(['Lunch']);
                expect(yield* readTitles(testDb)).toEqual(['Lunch']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('lets a row edited in the zone after the backup win over the restored snapshot', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;

                yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Lunch edited' WHERE title = 'Lunch'`);
                yield* pushDevice(testDb, cloud);
                yield* restoreAndReconcile(restored, cloud);

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch edited']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('does not resurrect a row that only exists in the pre-restore safety copy', () =>
            Effect.gen(function* () {
                const { preRestore, restored, cloud, account } = yield* setupBackup;
                const preRestoreSeed = new TestSeedService(preRestore);

                yield* preRestoreSeed.manualExpense({
                    accountId: account.id,
                    amount: 1_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Only in safety copy'
                });

                expect((yield* readOutboxRows(preRestore)).length).toBeGreaterThan(0);

                yield* onRestoredDevice(
                    preRestore,
                    Effect.flatMap(SyncResetRepository, repository => repository.clearSyncState())
                );

                expect(yield* readOutboxRows(preRestore)).toEqual([]);

                yield* restoreAndReconcile(restored, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);
                expect(yield* readTitles(testDb)).toEqual(['Cafe', 'Lunch']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('keeps every restored row when the zone inventory lists it, even if the fetch did not deliver it', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;
                const results = yield* reconcileWithoutFetch(restored, cloud.inventory(PERSONAL_SYNC_ZONE));

                expect(results).toEqual([]);
                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('deletes only restored rows absent from the zone inventory', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;
                const lunchSyncId = yield* readSyncId(testDb, 'Lunch');
                const inventory = new Set([...cloud.inventory(PERSONAL_SYNC_ZONE)].filter(recordName => recordName !== lunchSyncId));
                const results = yield* reconcileWithoutFetch(restored, inventory);

                expect(results.flatMap(result => result.deleted['Transaction'] ?? [])).toEqual([lunchSyncId]);
                expect(yield* readTitles(restored)).toEqual(['Cafe']);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('drops the marker of a deleted record without deleting anything', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;

                yield* restored.$client.unsafe(
                    `INSERT INTO sync_record (sync_zone, sync_id, record_type) VALUES ('personal', 'gone', 'Deleted')`
                );
                const results = yield* reconcileWithoutFetch(restored, cloud.inventory(PERSONAL_SYNC_ZONE));

                expect(results).toEqual([]);
                expect(yield* restored.$client.unsafe(`SELECT 1 FROM sync_record WHERE record_type = 'Deleted'`)).toEqual([]);
            })
        );

        it.effect('keeps an account whose share was not uploaded before the backup', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;

                yield* joinHousehold(restored, SyncZoneRoleEnum.OWNER, '__defaultOwner__');
                yield* shareAccount(restored, (yield* queryRows<{ readonly id: number }>(restored, 'SELECT id FROM accounts'))[0].id);
                yield* reconcileWithoutFetch(restored, cloud.inventory(PERSONAL_SYNC_ZONE));
                yield* onRestoredDevice(
                    restored,
                    Effect.flatMap(SyncRestoreReconciliationService, service => service.complete(HOUSEHOLD_SYNC_ZONE, new Set()))
                );

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);
                expect((yield* readOutbox(restored)).map(({ recordType }) => recordType).sort()).toEqual([
                    'Account',
                    'Transaction',
                    'Transaction'
                ]);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('uploads only rows the zone never held and keeps rows the zone holds out of the outbox', () =>
            Effect.gen(function* () {
                const { restored, cloud, account } = yield* setupBackup;
                const restoredSeed = new TestSeedService(restored);

                const restoredAccount = yield* restored.$client
                    .unsafe<{ readonly id: number }>(`SELECT id FROM accounts WHERE sync_id = ?`, [account.syncId ?? ''])
                    .pipe(Effect.map(([row]) => row));

                yield* restoredSeed.manualExpense({
                    accountId: restoredAccount.id,
                    amount: 2_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Created after restore'
                });
                yield* restored.$client.unsafe(`DELETE FROM sync_outbox`);
                yield* refreshAllBalances(restored);
                yield* restoreAndReconcile(restored, cloud);

                const outbox = yield* readOutbox(restored);
                const localOnlySyncId = yield* readSyncId(restored, 'Created after restore');

                expect(outbox.filter(({ recordType }) => recordType === 'Transaction').map(({ syncId }) => syncId)).toEqual([
                    localOnlySyncId
                ]);
                expect(outbox.some(({ recordType }) => recordType === 'Account')).toBe(false);
                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Created after restore', 'Lunch']);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );
    });
});
