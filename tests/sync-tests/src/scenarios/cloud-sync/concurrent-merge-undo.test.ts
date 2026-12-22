import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { ExternalSourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    AMOUNT,
    applyOnDevice,
    bootstrapDevices,
    onDevice,
    countRows,
    DELIVERIES,
    expectNothingPending,
    expectOnBoth,
    expectSettled,
    mergeRefundByHand,
    mergeRefundOnBoth,
    OPERATED_AT,
    pullBeforePush,
    pullOnDeviceB,
    settleAndExpectNothingLeft,
    pushDevice,
    pushNewIncomeMergeFromDeviceB,
    queryRows,
    readBalances,
    readLiveTransactions,
    reapplyAll,
    refreshAllBalances,
    refreshAndSettle,
    revertCanonicalMergeOf,
    revertMergeOf,
    revertOnDeviceB,
    separateOnDeviceA,
    settleDevices,
    standalone,
    testDb
} from '../../harness';

import type { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import type { DB } from '@budgie/contracts';

const readAccountId = (database: DB, externalId = 'mono-from') =>
    Effect.map(
        queryRows<{ readonly id: number }>(database, `SELECT id FROM accounts WHERE external_id = ?`, [externalId]),
        ([{ id }]) => id
    );

const TRANSFER_SPACING_MS = 30 * 86_400_000;

const operatedAfter = (milliseconds: number) => new Date(OPERATED_AT.getTime() + milliseconds);

const bootstrapTwoTransfers = bootstrapDevices(seed =>
    Effect.gen(function* () {
        yield* seed.accountPair();
        const from = yield* readAccountId(testDb);
        const to = yield* readAccountId(testDb, 'mono-to');
        const [{ id: mccCategoryId }] = yield* queryRows<{ readonly id: number }>(
            testDb,
            `SELECT id FROM mcc_categories WHERE mcc = '4829'`
        );

        for (const index of [0, 1]) {
            yield* seed.bankPairExpense(
                { externalId: `out-${index}`, operatedAt: operatedAfter(index * TRANSFER_SPACING_MS) },
                { accountId: from, amount: AMOUNT, mccCategoryId }
            );
            yield* seed.bankPairIncome(
                { externalId: `in-${index}`, operatedAt: operatedAfter(index * TRANSFER_SPACING_MS + 1_000) },
                { accountId: to, amount: AMOUNT, mccCategoryId }
            );
        }
    })
);

const bootstrapTwoCaptures = bootstrapDevices(seed =>
    Effect.gen(function* () {
        yield* seed.accountPair();
        const accountId = yield* readAccountId(testDb);

        for (const index of [0, 1]) {
            yield* seed.bankPairExpense(
                { externalId: `bank-${index}`, operatedAt: operatedAfter(index * 7_200_000) },
                { accountId, amount: AMOUNT }
            );
            yield* seed.manualExpense({
                accountId,
                amount: AMOUNT,
                operatedAt: operatedAfter(index * 7_200_000 + 60_000),
                title: 'Coffee Shop',
                externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
            });
        }
    })
);

const seedRefund = (seed: TestSeedService) =>
    Effect.gen(function* () {
        yield* seed.accountPair();
        const accountId = yield* readAccountId(testDb);

        yield* seed.refundedExpense({ accountId, expenseAmount: 50 * AMOUNT, refundAmounts: [50 * AMOUNT], title: 'StoreX' });

        return accountId;
    });

const bootstrapUnmergedRefund = bootstrapDevices(seedRefund);

const bootstrapRefundAndOtherExpense = bootstrapDevices(seed =>
    Effect.flatMap(seedRefund(seed), accountId =>
        seed.bankPairExpense(
            { externalId: 'other-expense', operatedAt: operatedAfter(-30 * 86_400_000) },
            { accountId, amount: 60 * AMOUNT }
        )
    )
);

const bootstrapCaptureOnEachDevice = Effect.gen(function* () {
    const devices = yield* bootstrapDevices(seed =>
        Effect.gen(function* () {
            yield* seed.accountPair();
            const accountId = yield* readAccountId(testDb);

            yield* seed.bankPairExpense({ externalId: 'bank-0', operatedAt: OPERATED_AT }, { accountId, amount: AMOUNT });
        })
    );

    for (const [index, seed, database] of [
        [1, new TestSeedService(testDb), testDb],
        [2, devices.seedB, devices.deviceB]
    ] as const) {
        const accountId = yield* readAccountId(database);

        yield* seed.manualExpense({
            accountId,
            amount: AMOUNT,
            operatedAt: operatedAfter(index * 60_000),
            title: 'Coffee Shop',
            externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
        });
        yield* reapplyAll(database);
        yield* refreshAllBalances(database);
    }

    return devices;
});

const moveRefundToOtherExpense = Effect.gen(function* () {
    const devices = yield* bootstrapRefundAndOtherExpense;

    yield* reapplyAll(testDb);
    yield* separateOnDeviceA;
    yield* mergeRefundByHand(testDb, 'other-expense');
    yield* pushDevice(testDb, devices.cloud);
    yield* reapplyAll(devices.deviceB);
    yield* refreshAllBalances(devices.deviceB);

    return devices;
});

const expectAllSeparate = (deviceB: DB) =>
    expectOnBoth(deviceB, readLiveTransactions, [standalone('other-expense'), standalone('rf-expense'), standalone('rf-refund-0')]);

const autoMergeOnDeviceB = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        yield* reapplyAll(deviceB);
        yield* refreshAllBalances(deviceB);
        yield* pushDevice(deviceB, cloud);
    });

const undoHandMergeThenAutoMergeOnDeviceB = Effect.gen(function* () {
    const devices = yield* bootstrapRefundAndOtherExpense;

    yield* mergeRefundByHand(testDb, 'other-expense');
    yield* separateOnDeviceA;
    yield* autoMergeOnDeviceB(devices.deviceB, devices.cloud);

    return devices;
});

const editAfterSeparationWithPendingMerge = Effect.gen(function* () {
    const devices = yield* pushNewIncomeMergeFromDeviceB;
    const { deviceB, cloud } = devices;
    const [batch] = cloud.pull('device-a');
    const [{ syncId: incomeSyncId }] = yield* queryRows<{ readonly syncId: string }>(
        deviceB,
        `SELECT sync_id AS syncId FROM transactions WHERE external_id = 'tx-income'`
    );

    yield* applyOnDevice(testDb, {
        ...batch,
        records: batch.records.filter(({ record }) => !JSON.stringify(record).includes(`"recordName":"${incomeSyncId}"`))
    });
    expect(yield* queryRows(testDb, `SELECT record_type FROM sync_pending`)).not.toHaveLength(0);

    yield* revertOnDeviceB(deviceB);
    yield* deviceB.$client.unsafe(
        `UPDATE transaction_entries SET amount = amount * 2
        WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`
    );
    yield* refreshAllBalances(deviceB);
    yield* pushDevice(deviceB, cloud);

    return devices;
});

const expectEditKept = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        const rounds = yield* refreshAndSettle(deviceB, cloud);

        yield* expectOnBoth(deviceB, readBalances, [-2 * AMOUNT, AMOUNT]);
        yield* expectSettled(deviceB, rounds, 4);
        yield* expectNothingPending(deviceB);
    });

describe('cloud-sync/concurrent merge and undo', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect.each(DELIVERIES)('#2416 keeps an undone refund separated when the other device pushes its merge first %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeRefundOnBoth;

                yield* separateOnDeviceA;
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, readLiveTransactions, [standalone('rf-expense'), standalone('rf-refund-0')]);
            })
        );

        it.effect.each(DELIVERIES)('#2416 keeps a hand re-merge made after an undo when the other device merged on its own %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapUnmergedRefund;

                yield* reapplyAll(testDb);
                yield* separateOnDeviceA;
                yield* mergeRefundByHand(testDb);
                yield* pushDevice(testDb, cloud);
                yield* reapplyAll(deviceB);
                yield* refreshAllBalances(deviceB);
                yield* pullOnDeviceB(deviceB, cloud, delivery);

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(
                    deviceB,
                    database => countRows(database, `transactions WHERE consolidation_parent_transaction_id IS NOT NULL`),
                    1
                );
            })
        );

        it.effect('#2430 keeps both incomes when the same transfer is undone on both devices', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapTwoTransfers;

                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* revertMergeOf(deviceB, 'out-0');
                yield* revertMergeOf(testDb, 'out-0');

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, readBalances, [-2 * AMOUNT, 2 * AMOUNT]);
            })
        );

        it.effect('#2417 keeps syncing when each device undoes a different capture merge', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapTwoCaptures;

                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* revertCanonicalMergeOf(testDb, 'bank-1');
                yield* revertCanonicalMergeOf(deviceB, 'bank-0');

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, readLiveTransactions, yield* readLiveTransactions(testDb));
            })
        );

        it.effect.each(DELIVERIES)(
            '#2429 keeps an amount edited after the separation when a stale pending merge is still waiting %o',
            delivery =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* editAfterSeparationWithPendingMerge;

                    yield* pullBeforePush(cloud, delivery);

                    yield* expectEditKept(deviceB, cloud);
                })
        );

        it.effect.each(DELIVERIES)('#2429 keeps the edited amount when the app stops before the merge deletion and resumes %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* editAfterSeparationWithPendingMerge;
                const batches = cloud.pull('device-a', delivery);

                for (const batch of batches.slice(
                    0,
                    batches.findIndex(({ deletions }) => deletions.length > 0)
                )) {
                    yield* applyOnDevice(testDb, batch);
                }

                yield* onDevice(
                    testDb,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                for (const batch of batches) {
                    yield* applyOnDevice(testDb, batch);
                }

                yield* expectEditKept(deviceB, cloud);
            })
        );

        it.effect.each(DELIVERIES)('#2416 lets a peer undo beat a hand re-merge made before this device saw it %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeRefundOnBoth;

                yield* settleDevices(testDb, deviceB, cloud);
                yield* revertOnDeviceB(deviceB);
                yield* mergeRefundByHand(deviceB);
                yield* separateOnDeviceA;
                yield* pushDevice(testDb, cloud);
                yield* pullOnDeviceB(deviceB, cloud, delivery);

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, readLiveTransactions, [standalone('rf-expense'), standalone('rf-refund-0')]);
            })
        );

        it.effect('#2416 does not hand a moved refund entry back to its income when only the income record arrives', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* moveRefundToOtherExpense;

                const [{ syncId: refundSyncId }] = yield* queryRows<{ readonly syncId: string }>(
                    deviceB,
                    `SELECT sync_id AS syncId FROM transactions WHERE external_id = 'rf-refund-0'`
                );
                const [batch] = cloud.pull('device-b');

                yield* applyOnDevice(deviceB, {
                    ...batch,
                    records: batch.records.filter(({ record }) => JSON.stringify(record).includes(`"recordName":"${refundSyncId}"`))
                });
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, {});

                expect(yield* readBalances(testDb)).toEqual([-60 * AMOUNT]);
            })
        );

        it.effect.each(DELIVERIES)('#2416 keeps the other expense a peer moved an undone refund to %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* moveRefundToOtherExpense;
                yield* pullOnDeviceB(deviceB, cloud, delivery);

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(
                    deviceB,
                    database =>
                        queryRows(
                            database,
                            `SELECT p.external_id AS parent FROM transactions t INNER JOIN transactions p
                            ON p.id = t.consolidation_parent_transaction_id WHERE t.external_id = 'rf-refund-0'`
                        ),
                    [{ parent: 'other-expense' }]
                );
            })
        );

        it.effect.each(DELIVERIES)('#2416 releases a peer merge into another expense that a local undo overrides on pull %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* undoHandMergeThenAutoMergeOnDeviceB;

                yield* pullBeforePush(cloud, delivery);
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectAllSeparate(deviceB);
            })
        );

        it.effect.each(DELIVERIES)(
            '#2416 releases a peer merge into another expense when the undo is pushed before the pull %o',
            delivery =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* undoHandMergeThenAutoMergeOnDeviceB;

                    yield* pushDevice(testDb, cloud);
                    yield* pullBeforePush(cloud, delivery);
                    yield* settleAndExpectNothingLeft(deviceB, cloud);

                    yield* expectAllSeparate(deviceB);
                })
        );

        it.effect.each(DELIVERIES)('#2416 lets an undone peer merge beat a hand merge into another expense %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapRefundAndOtherExpense;

                yield* autoMergeOnDeviceB(deviceB, cloud);
                yield* revertOnDeviceB(deviceB);
                yield* reapplyAll(testDb);
                yield* separateOnDeviceA;
                yield* mergeRefundByHand(testDb, 'other-expense');
                yield* pushDevice(testDb, cloud);
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);
                yield* pullOnDeviceB(deviceB, cloud, delivery);
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectAllSeparate(deviceB);
            })
        );

        it.effect.each(DELIVERIES)('keeps both captures when each device merged its own onto one bank expense %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapCaptureOnEachDevice;

                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);

                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(
                    deviceB,
                    database => countRows(database, `transaction_entries WHERE original_transaction_id IS NOT NULL`),
                    2
                );
            })
        );
    });
});
