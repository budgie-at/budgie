import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { cloudSyncStatusAtom } from '@app/cloud-sync/constant/cloud-sync-status-atom.constant';
import { TestSeedService, assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { CloudSyncStatusEnum, SYNC_RECORD_SCHEMA_VERSION, SyncApplyService } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, Db } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Schema from 'effect/Schema';

import { isRecord } from '@rnw-community/shared';

import {
    FakeCloudTransport,
    testDb,
    onDevice,
    pullDevice,
    pushDevice,
    readOutboxRows,
    refreshAllBalances,
    OPERATED_AT,
    fetchedEvent,
    metaWith,
    reconfigureAndAcknowledgeMeta,
    runSyncService,
    flattenBatches,
    readOutboxCount,
    seed
} from '../../harness';

import type { DB } from '@budgie/contracts';

const DEVICE_B = 'device-b';
const jsonRecord = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));
const NEWER_SCHEMA_VERSION = SYNC_RECORD_SCHEMA_VERSION + 1;

const readEnvelope = (database: DB, recordType: string) =>
    database.$client
        .unsafe<{ readonly payload: string }>(`SELECT payload FROM sync_record WHERE record_type = ? LIMIT 1`, [recordType])
        .pipe(
            Effect.flatMap(([row]) => Schema.decodeEffect(jsonRecord)(row.payload)),
            Effect.orDie
        );

const withFields = (envelope: Record<string, unknown>, patch: Record<string, unknown>, overrides: Record<string, unknown> = {}) => {
    const fields = envelope['encryptedFields'];

    return { ...envelope, ...overrides, encryptedFields: { ...(isRecord(fields) ? fields : {}), ...patch } };
};

const readHeldEnvelopes = (database: DB) =>
    database.$client
        .unsafe<{ readonly payload: string }>('SELECT payload FROM sync_pending ORDER BY id')
        .pipe(Effect.flatMap(Effect.forEach(({ payload }) => Schema.decodeEffect(jsonRecord)(payload))), Effect.orDie);

const readWalletMoney = (database: DB) =>
    database.$client.unsafe(
        `SELECT e.amount, t.comment, b.amount AS balance FROM transactions t
        JOIN transaction_entries e ON e.transaction_id = t.id
        JOIN account_balances b ON b.account_id = e.account_id`
    );

const LIVE_WALLETS = `accounts WHERE title = 'Wallet' AND deleted_at IS NULL`;

const countWhere = (database: DB, sql: string) =>
    database.$client.unsafe<{ readonly total: number }>(`SELECT COUNT(*) AS total FROM ${sql}`).pipe(Effect.map(([row]) => row.total));

const baseline = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        yield* resetTestDb(deviceB);

        const seed = new TestSeedService(testDb);
        const account = yield* seed.account({ title: 'Wallet' });
        const transaction = yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Cafe' });

        yield* seed.tag('Future');

        yield* refreshAllBalances(testDb);
        yield* pushDevice(testDb, cloud);
        yield* pullDevice(deviceB, cloud, DEVICE_B);

        return { transaction };
    });

const baselineMove = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        yield* baseline(deviceB, cloud);

        const accountEnvelope = yield* readEnvelope(testDb, 'Account');

        return {
            target: withFields(accountEnvelope, { movedFrom: PERSONAL_SYNC_ZONE }, { zone: HOUSEHOLD_SYNC_ZONE }),
            tombstone: withFields(accountEnvelope, { deletedAt: 1_790_000_000_000, movedTo: HOUSEHOLD_SYNC_ZONE })
        };
    });

describe('cloud-sync/apply-versioning', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('pauses the zone on a newer schemaVersion record, loses no column value, and applies it in full after the upgrade', () =>
            Effect.gen(function* () {
                const deviceB = yield* Db;
                const cloud = new FakeCloudTransport();
                const { transaction } = yield* baseline(deviceB, cloud);
                const tagEnvelope = yield* readEnvelope(testDb, 'Tag');
                const before = yield* readWalletMoney(deviceB);

                yield* deviceB.$client.unsafe(`UPDATE transactions SET title = 'Edited on B'`);
                yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Remote', comment = 'Newer' WHERE id = ?`, [transaction.id]);
                yield* testDb.$client.unsafe(`UPDATE transaction_entries SET amount = 7000000 WHERE transaction_id = ?`, [transaction.id]);
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);

                const newer = [
                    withFields(
                        yield* readEnvelope(testDb, 'Transaction'),
                        { unknownField: 'kept' },
                        { schemaVersion: NEWER_SCHEMA_VERSION }
                    ),
                    withFields(
                        tagEnvelope,
                        { title: 'Fresh' },
                        { schemaVersion: NEWER_SCHEMA_VERSION, recordName: '0192a000-0000-7000-8000-00000000f00d' }
                    )
                ];

                expect(yield* readWalletMoney(testDb)).not.toEqual(before);
                cloud.upload(newer);

                const results = yield* pullDevice(deviceB, cloud, DEVICE_B);
                const last = results[results.length - 1];

                expect(last.pausedZones).toEqual([{ syncZone: PERSONAL_SYNC_ZONE, requiredSchemaVersion: NEWER_SCHEMA_VERSION }]);
                expect(last.rejected).toEqual([]);
                expect(yield* readHeldEnvelopes(deviceB)).toEqual(newer);
                expect(yield* readWalletMoney(deviceB)).toEqual(before);
                expect(yield* countWhere(deviceB, `tags WHERE title = 'Fresh'`)).toBe(0);
                expect(yield* countWhere(deviceB, `transactions WHERE title = 'Edited on B'`)).toBe(1);
                expect((yield* readOutboxRows(deviceB)).length).toBeGreaterThan(0);
                expect(
                    yield* onDevice(
                        deviceB,
                        Effect.flatMap(SyncApplyService, service => service.findPausedZones)
                    )
                ).toHaveLength(1);
                yield* assertStoredBalancesMatchLedger(deviceB);

                yield* deviceB.$client.unsafe(`UPDATE sync_pending SET payload = json_set(payload, '$.schemaVersion', ?)`, [
                    SYNC_RECORD_SCHEMA_VERSION
                ]);

                const resumed = yield* onDevice(
                    deviceB,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                expect(resumed.pausedZones).toEqual([]);
                expect(resumed.rejected).toEqual([]);
                expect(yield* readWalletMoney(deviceB)).toEqual(yield* readWalletMoney(testDb));
                expect(yield* countWhere(deviceB, `tags WHERE title = 'Fresh'`)).toBe(1);
                expect(yield* countWhere(deviceB, `sync_pending`)).toBe(0);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('ignores a move tombstone that arrives after its target', () =>
            Effect.gen(function* () {
                const deviceB = yield* Db;
                const cloud = new FakeCloudTransport();
                const { target, tombstone } = yield* baselineMove(deviceB, cloud);

                cloud.upload([target]);
                yield* pullDevice(deviceB, cloud, DEVICE_B);
                cloud.upload([tombstone]);

                const afterTombstone = yield* pullDevice(deviceB, cloud, DEVICE_B);

                expect(afterTombstone[0].heldBack).toBe(0);
                expect(yield* countWhere(deviceB, LIVE_WALLETS)).toBe(1);
                yield* assertStoredBalancesMatchLedger(deviceB);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('holds a move tombstone that arrives alone until its target arrives', () =>
            Effect.gen(function* () {
                const deviceB = yield* Db;
                const cloud = new FakeCloudTransport();
                const { target, tombstone } = yield* baselineMove(deviceB, cloud);

                cloud.upload([tombstone]);

                const alone = yield* pullDevice(deviceB, cloud, DEVICE_B);

                expect(alone[0].heldBack).toBe(1);
                expect(yield* countWhere(deviceB, `accounts WHERE title = 'Wallet' AND deleted_at IS NOT NULL`)).toBe(0);

                cloud.upload([target]);

                const afterTarget = yield* pullDevice(deviceB, cloud, DEVICE_B);

                expect(afterTarget[0].heldBack).toBe(0);
                expect(yield* countWhere(deviceB, LIVE_WALLETS)).toBe(1);
                expect(yield* countWhere(deviceB, `sync_pending`)).toBe(0);
                yield* assertStoredBalancesMatchLedger(deviceB);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );
    });
    it.effect('reports update required and withholds uploads when a fetched record has a newer schemaVersion', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* service.handleFetchedChanges(
                    fetchedEvent([{ ...metaWith(''), recordName: 'newer-tag', recordType: 'Tag', schemaVersion: NEWER_SCHEMA_VERSION }])
                );

                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.UPDATE_REQUIRED);

                const savedBefore = flattenBatches(context.transport.calls.savedBatches).length;

                yield* seed.account({ title: 'Created while paused' });
                yield* service.drain;

                expect(
                    flattenBatches(context.transport.calls.savedBatches)
                        .slice(savedBefore)
                        .filter(record => record.zoneName === 'Personal' && record.recordType !== 'SyncDevice')
                ).toEqual([]);
                expect(yield* readOutboxCount).toBeGreaterThan(0);
            })
        )
    );
    it.effect('retains all paused records when resume cannot decode a later payload', () =>
        onDevice(
            testDb,
            Effect.gen(function* () {
                yield* testDb.$client.unsafe(
                    "INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload) VALUES (?, 'first', 'Account', 'SchemaVersion', ?, '{}'), (?, 'second', 'Account', 'SchemaVersion', ?, 'invalid')",
                    [PERSONAL_SYNC_ZONE, PERSONAL_SYNC_ZONE, PERSONAL_SYNC_ZONE, PERSONAL_SYNC_ZONE]
                );
                expect(Exit.isFailure(yield* Effect.exit((yield* SyncApplyService).resume()))).toBe(true);
                expect(yield* testDb.$client.unsafe('SELECT sync_id FROM sync_pending ORDER BY id')).toEqual([
                    { sync_id: 'first' },
                    { sync_id: 'second' }
                ]);
            })
        )
    );
});
