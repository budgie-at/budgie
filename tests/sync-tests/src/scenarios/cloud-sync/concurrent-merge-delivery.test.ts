import { assertStoredBalancesMatchLedger, makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    testDb,
    seedNewIncomeOnDeviceB,
    onDevice,
    expectNothingPending,
    expectOnBoth,
    expectSettled,
    mergeDuplicateCaptureOnBoth,
    mergeRefundByHand,
    countRows,
    mergeNewIncomeOnDeviceB,
    mergeRefundOnBoth,
    applyOnDevice,
    reapplyAll,
    revertOnDeviceB,
    separateOnDeviceAThenPullOnB,
    standalone,
    pullWithAutomation,
    pushDevice,
    pushNewIncomeMergeFromDeviceB,
    queryRows,
    readBalances,
    readLiveTransactions,
    refreshAllBalances,
    refreshAndSettle,
    AMOUNT
} from '../../harness';

import type { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import type { DB } from '@budgie/contracts';

const ORDERS = ['upload', 'reverse'] as const;

const pullRecordByRecord = (cloud: FakeCloudTransport, order: (typeof ORDERS)[number]) =>
    pullWithAutomation(testDb, cloud, 'device-a', { chunkSize: 1, order }, assertStoredBalancesMatchLedger(testDb));

const expectConverged = (deviceB: DB, cloud: FakeCloudTransport, balances = [-AMOUNT, AMOUNT]) =>
    Effect.gen(function* () {
        const rounds = yield* refreshAndSettle(deviceB, cloud);

        yield* expectSettled(deviceB, rounds, 4);
        yield* expectNothingPending(deviceB);
        yield* expectOnBoth(deviceB, readBalances, balances);
    });

const commentOnDeviceA = (externalId: string) =>
    testDb.$client.unsafe(`UPDATE transactions SET comment = 'local note' WHERE external_id = ?`, [externalId]);

describe('cloud-sync/concurrent merge delivered record by record', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('pull before push', it => {
        it.effect.each(ORDERS)('#2419 resolves the reference loop when records arrive one at a time in %s order', order =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pushNewIncomeMergeFromDeviceB;

                yield* commentOnDeviceA('tx-expense');
                yield* pullRecordByRecord(cloud, order);

                expect(yield* queryRows(testDb, `SELECT record_type, missing_record_type FROM sync_pending`)).toEqual([]);
                expect(yield* readLiveTransactions(testDb)).toEqual(yield* readLiveTransactions(deviceB));
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect.each(ORDERS)('#2429 keeps the money when the separation of a pending merge arrives record by record in %s order', order =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeNewIncomeOnDeviceB;

                yield* revertOnDeviceB(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* pullRecordByRecord(cloud, order);
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect.each(ORDERS)('#2418 keeps a re-merge from the other device that arrives record by record in %s order', order =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeNewIncomeOnDeviceB;

                yield* refreshAndSettle(deviceB, cloud);
                yield* revertOnDeviceB(deviceB);
                yield* deviceB.$client.unsafe(`DELETE FROM transaction_rejected_groups`);
                yield* reapplyAll(deviceB);
                yield* commentOnDeviceA('tx-expense');
                yield* pushDevice(deviceB, cloud);
                yield* pullRecordByRecord(cloud, order);

                expect(yield* queryRows(testDb, `SELECT record_type FROM sync_pending`)).toEqual([]);
                expect(yield* readLiveTransactions(testDb)).toEqual(yield* readLiveTransactions(deviceB));
                yield* expectConverged(deviceB, cloud);
                expect((yield* readLiveTransactions(testDb)).map(({ consolidationType }) => consolidationType)).toEqual([
                    'TRANSFER_PAIR',
                    null,
                    null
                ]);
            })
        );

        it.effect.each(ORDERS)(
            '#2417 keeps the money when the other device merges a separated capture again, delivered in %s order',
            order =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* mergeDuplicateCaptureOnBoth;

                    yield* separateOnDeviceAThenPullOnB(deviceB, cloud);
                    yield* deviceB.$client.unsafe(`DELETE FROM transaction_rejected_groups`);
                    yield* reapplyAll(deviceB);
                    yield* refreshAllBalances(deviceB);
                    yield* pushDevice(deviceB, cloud);
                    yield* pullRecordByRecord(cloud, order);

                    yield* expectConverged(deviceB, cloud, [-2 * AMOUNT]);
                    yield* expectOnBoth(deviceB, readLiveTransactions, [standalone(null), standalone('bank-coffee')]);
                })
        );

        it.effect.each(ORDERS)('#2416 keeps a refund merged again by hand on the other device, delivered in %s order', order =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeRefundOnBoth;

                yield* separateOnDeviceAThenPullOnB(deviceB, cloud);

                yield* mergeRefundByHand(deviceB);
                yield* commentOnDeviceA('rf-expense');
                yield* pushDevice(deviceB, cloud);
                yield* pullRecordByRecord(cloud, order);

                const rounds = yield* refreshAndSettle(deviceB, cloud);

                yield* expectSettled(deviceB, rounds, 4);
                yield* expectNothingPending(deviceB);
                yield* expectOnBoth(
                    deviceB,
                    database => countRows(database, `transactions WHERE consolidation_parent_transaction_id IS NOT NULL`),
                    1
                );
                yield* expectOnBoth(deviceB, database => countRows(database, `transactions WHERE refund_auto_pair_disabled = 1`), 1);
            })
        );

        it.effect('#2419 keeps the whole loop pending while a member waits for a record outside it', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pushNewIncomeMergeFromDeviceB;
                const seedB = new TestSeedService(deviceB);
                const tag = yield* seedB.tag('Trip');
                const [{ id: mergeId }] = yield* queryRows<{ readonly id: number }>(
                    deviceB,
                    `SELECT id FROM transactions WHERE consolidation_type IS NOT NULL`
                );

                yield* seedB.transactionTag(mergeId, tag.id);
                yield* refreshAllBalances(deviceB);
                yield* pushDevice(deviceB, cloud);

                const [batch] = cloud.pull('device-a');
                const withoutTag = {
                    ...batch,
                    records: batch.records.filter(({ record }) => !JSON.stringify(record).includes('"recordType":"Tag"'))
                };

                yield* applyOnDevice(testDb, withoutTag);

                expect(yield* queryRows(testDb, `SELECT record_type FROM sync_pending`)).toHaveLength(3);
                expect((yield* readLiveTransactions(testDb)).map(({ externalId }) => externalId)).toEqual(['tx-expense']);
                yield* assertStoredBalancesMatchLedger(testDb);

                yield* applyOnDevice(testDb, batch);

                expect(yield* queryRows(testDb, `SELECT record_type FROM sync_pending`)).toEqual([]);
                expect(yield* readLiveTransactions(testDb)).toEqual(yield* readLiveTransactions(deviceB));
            })
        );

        it.effect.each([false, true])(
            'resolves a merge held by an old version of its income once the update arrives, resumed between: %s',
            isResumed =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* seedNewIncomeOnDeviceB;

                    yield* pushDevice(deviceB, cloud);
                    const [{ syncId }] = yield* queryRows<{ readonly syncId: string }>(
                        deviceB,
                        `SELECT sync_id AS syncId FROM transactions WHERE external_id = 'tx-income'`
                    );
                    const isIncome = ({ record }: { readonly record: unknown }) =>
                        JSON.stringify(record).includes(`"recordName":"${syncId}"`);
                    const [{ records: oldRecords }] = cloud.pull('spy');

                    yield* reapplyAll(deviceB);
                    yield* pushDevice(deviceB, cloud);
                    const [batch] = cloud.pull('device-a');

                    yield* applyOnDevice(testDb, { ...batch, records: batch.records.filter(record => !isIncome(record)) });
                    yield* applyOnDevice(testDb, { records: oldRecords.filter(isIncome), deletions: [] });

                    if (isResumed) {
                        yield* onDevice(
                            testDb,
                            Effect.flatMap(SyncApplyService, service => service.resume())
                        );
                    }

                    yield* applyOnDevice(testDb, { records: batch.records.filter(isIncome), deletions: [] });

                    expect(yield* queryRows(testDb, `SELECT record_type FROM sync_pending`)).toEqual([]);
                    yield* expectConverged(deviceB, cloud);
                    yield* expectOnBoth(deviceB, readLiveTransactions, yield* readLiveTransactions(testDb));
                })
        );
    });
});
