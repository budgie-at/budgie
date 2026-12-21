import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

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
    readOutboxRows
} from '../../harness';

import type { DB } from '@budgie/contracts';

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
            `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids)
            SELECT 'rejected-group', sync_zone, id, json_array(sync_id, 'z-other-sync-id') FROM transactions`
        );

        if (isOutboxClearedAfterSeparate) {
            yield* deviceB.$client.unsafe(`DELETE FROM sync_outbox`);
        }

        yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Cafe edited' WHERE id = ?`, [transaction.id]);
        yield* pushDevice(testDb, cloud);
        yield* pullDevice(deviceB, cloud, DEVICE_B);

        return { deviceB, cloud };
    });

describe('cloud-sync/apply-rejected-groups', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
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
    });
});
