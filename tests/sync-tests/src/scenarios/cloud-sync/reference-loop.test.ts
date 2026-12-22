import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    applyOnDevice,
    countLikeScans,
    expectNothingPending,
    expectSettled,
    holdAsAwaitingTransactions,
    onDevice,
    pushExpensesAwaitingAParent,
    pushNewIncomeMergeFromDeviceB,
    queryRows,
    readLiveTransactions,
    refreshAndSettle,
    testDb
} from '../../harness';

describe('cloud-sync/reference loop', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('scans no payloads for records that wait on an absent transaction', () =>
            Effect.gen(function* () {
                const { waiting, unrelated, more } = yield* pushExpensesAwaitingAParent(12);

                yield* applyOnDevice(testDb, waiting);
                expect(yield* queryRows(testDb, `SELECT DISTINCT missing_record_type FROM sync_pending`)).toEqual([
                    { missing_record_type: 'transactions' }
                ]);

                const unrelatedScans = yield* countLikeScans(applyOnDevice(testDb, unrelated));
                const moreScans = yield* countLikeScans(applyOnDevice(testDb, more));

                expect({ unrelatedScans, moreScans }).toEqual({ unrelatedScans: 0, moreScans: 0 });
            })
        );

        it.effect('resolves a loop already stuck in sync_pending when sync resumes', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pushNewIncomeMergeFromDeviceB;
                const [batch] = cloud.pull('device-a');

                yield* holdAsAwaitingTransactions(testDb, batch);
                yield* onDevice(
                    testDb,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                expect(yield* queryRows(testDb, `SELECT record_type FROM sync_pending`)).toEqual([]);
                expect(yield* readLiveTransactions(testDb)).toEqual(yield* readLiveTransactions(deviceB));
            })
        );

        it.effect('keeps a source pending when the merge of its loop is rejected', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pushNewIncomeMergeFromDeviceB;

                yield* testDb.$client.unsafe(
                    `CREATE TEMP TRIGGER reject_merge BEFORE INSERT ON transactions WHEN NEW.consolidation_type IS NOT NULL
                    BEGIN SELECT RAISE(ABORT, 'rejected merge'); END`
                );

                const [batch] = cloud.pull('device-a');
                const result = yield* applyOnDevice(testDb, batch);

                yield* testDb.$client.unsafe(`DROP TRIGGER reject_merge`);

                expect(result.rejected).toHaveLength(1);
                expect((yield* readLiveTransactions(testDb)).map(({ externalId }) => externalId)).toEqual(['tx-expense']);

                yield* onDevice(
                    testDb,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                expect(yield* readLiveTransactions(testDb)).toEqual(yield* readLiveTransactions(deviceB));

                const rounds = yield* refreshAndSettle(deviceB, cloud);

                yield* expectSettled(deviceB, rounds, 4);
                yield* expectNothingPending(deviceB);
            })
        );
    });
});
