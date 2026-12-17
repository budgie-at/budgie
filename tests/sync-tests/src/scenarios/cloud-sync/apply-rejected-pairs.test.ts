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
    pushSeededExpense
} from '../../harness';

import type { DB } from '@budgie/contracts';

const countRejectedPairs = (database: DB) =>
    database.$client
        .unsafe<{ readonly count: number }>(`SELECT COUNT(*) AS count FROM transaction_rejected_pairs`)
        .pipe(Effect.map(([row]) => row.count));

describe('cloud-sync/apply-rejected-pairs', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('keeps a local rejected pair when an incoming record omits the rejected pairs', () =>
            Effect.gen(function* () {
                const deviceB = yield* Db;
                const cloud = new FakeCloudTransport();
                const { transaction } = yield* pushSeededExpense(deviceB, cloud);

                yield* pullDevice(deviceB, cloud, DEVICE_B);
                yield* pullDevice(testDb, cloud, DEVICE_A);
                yield* deviceB.$client.unsafe(
                    `INSERT INTO transaction_rejected_pairs (transaction_id, first_sync_id, second_sync_id)
                    SELECT id, sync_id, 'z-other-sync-id' FROM transactions`
                );
                yield* deviceB.$client.unsafe(`DELETE FROM sync_outbox`);
                yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Cafe edited' WHERE id = ?`, [transaction.id]);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, DEVICE_B);

                expect(yield* deviceB.$client.unsafe<{ readonly title: string }>(`SELECT title FROM transactions`)).toEqual([
                    { title: 'Cafe edited' }
                ]);
                expect(yield* countRejectedPairs(deviceB)).toBe(1);
            })
        );
    });
});
