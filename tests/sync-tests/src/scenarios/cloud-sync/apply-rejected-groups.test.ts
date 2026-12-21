import { makeTestDatabase } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import {
    Db,
    FakeCloudTransport,
    makeTestDbLayer,
    testDb,
    pullDevice,
    pushDevice,
    DEVICE_A,
    DEVICE_B,
    pushSeededExpense,
    readOutboxRows,
    reapplyAutomation
} from '../../harness';

import type { DB } from '@budgie/contracts';

const UnknownRecord = Schema.Record(Schema.String, Schema.Unknown);
const JsonRecord = UnknownRecord.pipe(Schema.fromJsonString);
const JsonRows = UnknownRecord.pipe(Schema.Array, Schema.fromJsonString);

const countRejectedGroups = (database: DB) =>
    database.$client
        .unsafe<{ readonly count: number }>(`SELECT COUNT(*) AS count FROM transaction_rejected_groups`)
        .pipe(Effect.map(([row]) => row.count));

const separateLocallyThenPullRemoteEdit = (isOutboxClearedAfterSeparate: boolean) =>
    Effect.gen(function* () {
        const deviceB = yield* Db;
        const cloud = new FakeCloudTransport();
        const { transaction } = yield* pushSeededExpense(deviceB, cloud);

        yield* pullDevice(deviceB, cloud, DEVICE_B);
        yield* pullDevice(testDb, cloud, DEVICE_A);
        yield* deviceB.$client.unsafe(`DELETE FROM sync_outbox`);
        yield* deviceB.$client.unsafe(
            `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
            SELECT 'rejected-group', sync_zone, id, json_array(sync_id, 'z-other-sync-id'), '[]' FROM transactions`
        );

        if (isOutboxClearedAfterSeparate) {
            yield* deviceB.$client.unsafe(`DELETE FROM sync_outbox`);
        }

        yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Cafe edited' WHERE id = ?`, [transaction.id]);
        yield* pushDevice(testDb, cloud);
        yield* pullDevice(deviceB, cloud, DEVICE_B);

        return { deviceB, cloud };
    });

const pullRejectedGroupWith = (overrides: Readonly<Record<string, string>> | null) =>
    Effect.gen(function* () {
        const deviceB = yield* Db;
        const cloud = new FakeCloudTransport();

        yield* pushSeededExpense(deviceB, cloud);
        yield* testDb.$client.unsafe(
            `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
            SELECT 'rejected-group', sync_zone, id, json_array(sync_id, 'z-other-sync-id'), json_array('z-other-sync-id') FROM transactions`
        );
        yield* pushDevice(testDb, cloud);

        const [{ payload }] = yield* testDb.$client.unsafe<{ readonly payload: string }>(
            `SELECT payload FROM sync_record WHERE record_type = 'Transaction'`
        );
        const envelope = yield* Schema.decodeEffect(JsonRecord)(payload).pipe(Effect.orDie);
        const fields = yield* Schema.decodeUnknownEffect(UnknownRecord)(envelope['encryptedFields']).pipe(Effect.orDie);
        const groups = yield* Schema.decodeUnknownEffect(JsonRows)(fields['rejectedGroups']).pipe(Effect.orDie);
        const rejectedGroups = yield* Schema.encodeEffect(JsonRows)([
            ...groups,
            ...(isDefined(overrides) ? groups.map(group => ({ ...group, syncId: 'invalid-rejected-group', ...overrides })) : [])
        ]).pipe(Effect.orDie);

        cloud.upload([{ ...envelope, encryptedFields: { ...fields, title: 'Cafe edited', rejectedGroups } }]);

        const results = yield* pullDevice(deviceB, cloud, DEVICE_B);

        return { deviceB, results };
    });

const expectOnlyValidRejectedGroupApplied = (deviceB: DB, results: Effect.Success<ReturnType<typeof pullRejectedGroupWith>>['results']) =>
    Effect.gen(function* () {
        expect(results.flatMap(result => result.rejected)).toHaveLength(0);
        expect(yield* deviceB.$client.unsafe<{ readonly title: string }>(`SELECT title FROM transactions`)).toEqual([
            { title: 'Cafe edited' }
        ]);
        expect(
            yield* deviceB.$client.unsafe<{ readonly syncId: string }>(`SELECT sync_id AS syncId FROM transaction_rejected_groups`)
        ).toEqual([{ syncId: 'rejected-group' }]);
    });

const expectRejectedGroupTransferMembersKept = (
    deviceB: DB,
    results: Effect.Success<ReturnType<typeof pullRejectedGroupWith>>['results']
) =>
    Effect.gen(function* () {
        expect(results.flatMap(result => result.rejected)).toHaveLength(0);
        expect(
            yield* deviceB.$client.unsafe<{ readonly transferMemberSyncIds: string }>(
                `SELECT transfer_member_sync_ids AS transferMemberSyncIds FROM transaction_rejected_groups`
            )
        ).toEqual([{ transferMemberSyncIds: '["z-other-sync-id"]' }]);
    });

describe('cloud-sync/apply-rejected-groups', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect.each(['[]', '[""]', 'not-valid-json', '["z-other-sync-id","a-sync-id"]', '["a-sync-id","a-sync-id"]'])(
            'applies the transaction and its valid rejected group but drops an incoming group whose members are %s',
            memberSyncIds =>
                Effect.gen(function* () {
                    const { deviceB, results } = yield* pullRejectedGroupWith({ memberSyncIds });

                    yield* expectOnlyValidRejectedGroupApplied(deviceB, results);
                })
        );

        it.effect.each(['not-valid-json', '[""]', '["not-a-member"]', '["z-other-sync-id","z-other-sync-id"]'])(
            'applies the transaction and its valid rejected group but drops an incoming group whose transfer members are %s',
            transferMemberSyncIds =>
                Effect.gen(function* () {
                    const { deviceB, results } = yield* pullRejectedGroupWith({ transferMemberSyncIds });

                    yield* expectOnlyValidRejectedGroupApplied(deviceB, results);
                })
        );

        it.effect('keeps the transfer members of a rejected group pulled from another device', () =>
            Effect.gen(function* () {
                const { deviceB, results } = yield* pullRejectedGroupWith(null);

                yield* expectRejectedGroupTransferMembersKept(deviceB, results);
            })
        );

        it.effect.each([false, true])(
            'updates the transfer members of a rejected group when another device separates the group again (local edit pending: %s)',
            isLocalEditPending =>
                Effect.gen(function* () {
                    const deviceB = yield* Db;
                    const cloud = new FakeCloudTransport();

                    yield* pushSeededExpense(deviceB, cloud);
                    yield* testDb.$client.unsafe(
                        `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
                    SELECT 'rejected-group', sync_zone, id, json_array(sync_id, 'z-other-sync-id'), '[]' FROM transactions`
                    );
                    yield* pushDevice(testDb, cloud);
                    yield* pullDevice(deviceB, cloud, DEVICE_B);
                    yield* testDb.$client.unsafe(
                        `UPDATE transaction_rejected_groups SET transfer_member_sync_ids = json_array('z-other-sync-id')`
                    );
                    yield* pushDevice(testDb, cloud);

                    if (isLocalEditPending) {
                        yield* deviceB.$client.unsafe(`UPDATE transactions SET title = 'Cafe edited'`);
                    }

                    const results = yield* pullDevice(deviceB, cloud, DEVICE_B);

                    yield* expectRejectedGroupTransferMembersKept(deviceB, results);
                })
        );

        it.effect('keeps the pending upload of a local rejected group when a remote edit omits it', () =>
            Effect.gen(function* () {
                const { deviceB } = yield* separateLocallyThenPullRemoteEdit(false);
                const outbox = yield* readOutboxRows(deviceB);

                expect(yield* countRejectedGroups(deviceB)).toBe(1);
                expect(
                    outbox.filter(row => row.recordType === 'Transaction' && row.changedColumns.includes('transaction_rejected_groups'))
                ).toHaveLength(1);
            })
        );

        it.effect('re-uploads a local rejected group that an incoming record omits once the outbox is empty', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* separateLocallyThenPullRemoteEdit(true);

                expect(
                    (yield* readOutboxRows(deviceB)).filter(
                        row => row.recordType === 'Transaction' && row.changedColumns.includes('transaction_rejected_groups')
                    )
                ).toHaveLength(1);

                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, DEVICE_A);

                expect(yield* countRejectedGroups(testDb)).toBe(1);
            })
        );

        it.effect('keeps a local rejected group when an incoming record omits the rejected groups', () =>
            Effect.gen(function* () {
                const { deviceB } = yield* separateLocallyThenPullRemoteEdit(true);

                expect(yield* deviceB.$client.unsafe<{ readonly title: string }>(`SELECT title FROM transactions`)).toEqual([
                    { title: 'Cafe edited' }
                ]);
                expect(yield* countRejectedGroups(deviceB)).toBe(1);
            })
        );
        it.effect('looks for rejected groups to separate only after an apply that touched a transaction', () =>
            Effect.gen(function* () {
                const statements: string[] = [];
                const database = yield* makeTestDatabase(testDb.$client, queryText => statements.push(queryText));
                const countGroupReads = () => statements.filter(statement => statement.includes('transaction_rejected_groups')).length;

                yield* reapplyAutomation(database, []);

                expect(countGroupReads()).toBe(0);

                yield* reapplyAutomation(database, ['touched-sync-id']);

                expect(countGroupReads()).toBeGreaterThan(0);
            })
        );
    });
});
