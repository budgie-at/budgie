import { assertStoredBalancesMatchLedger, TestSeedService, makeTestDbLayer } from '@budgie-at/test-kit';
import { ExternalSourceEnum, PRECISION } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    testDb,
    bootstrapDevices,
    countRows,
    expectSettled,
    pullDevice,
    refreshAllBalances,
    revertAllMerges,
    revertMergeOf,
    OPERATED_AT,
    pullWithAutomation,
    pushDevice,
    queryRows,
    refreshAndSettle,
    seedBankPair,
    seedP2pFiatTransferFixture,
    TestLayer,
    P2P_OPERATED_AT,
    P2P_USDT_AMOUNT,
    AMOUNT,
    readBalances,
    readLiveTransactions,
    standalone,
    expectOnBoth,
    expectNothingPending,
    separateOnDeviceA,
    bootstrapTransferMccDevices,
    expectSettledSeparateTransfer,
    mergeNewIncomeOnDeviceB,
    revertOnDeviceB,
    mirrorMarketData,
    reapplyAll,
    DELIVERIES,
    pullBeforePush,
    mergeDuplicateCaptureOnBoth,
    mergeRefundOnBoth
} from '../../harness';

describe('cloud-sync/concurrent merge and separate', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect.each(DELIVERIES)('#2418 counts money once when a merge loses legs to the separation on the other device %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapDevices(() =>
                    Effect.gen(function* () {
                        const fixture = yield* seedP2pFiatTransferFixture();

                        yield* seedBankPair.expense(
                            { externalId: 'bank-1', operatedAt: new Date(P2P_OPERATED_AT.getTime() + 60_000) },
                            { accountId: fixture.bankAccount.id, amount: 3840 * PRECISION }
                        );
                        yield* seedBankPair.income(
                            { externalId: 'binance:c2c:buy-1', operatedAt: P2P_OPERATED_AT },
                            { accountId: fixture.binanceAccount.id, amount: P2P_USDT_AMOUNT }
                        );
                    }).pipe(Effect.provide(TestLayer))
                );

                yield* mirrorMarketData(deviceB);
                yield* reapplyAll(testDb);
                yield* separateOnDeviceA;

                const [{ id: bankAccountId }] = yield* queryRows<{ readonly id: number }>(
                    deviceB,
                    `SELECT id FROM accounts WHERE external_source = ?`,
                    [ExternalSourceEnum.MONOBANK]
                );

                yield* new TestSeedService(deviceB).bankPairExpense(
                    { externalId: 'bank-2', operatedAt: new Date(P2P_OPERATED_AT.getTime() + 90_000) },
                    { accountId: bankAccountId, amount: 160 * PRECISION }
                );
                yield* reapplyAll(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);

                const rounds = yield* refreshAndSettle(deviceB, cloud);

                yield* expectOnBoth(deviceB, readBalances, [-4000 * PRECISION]);
                yield* expectSettled(deviceB, rounds, 4);
                yield* expectNothingPending(deviceB);
            })
        );

        it.effect('#2419 applies a new transaction and the merge that absorbs it in one pull', () =>
            Effect.gen(function* () {
                const { deviceB } = yield* mergeNewIncomeOnDeviceB;

                expect(yield* queryRows(testDb, `SELECT record_type, missing_record_type FROM sync_pending`)).toEqual([]);
                expect(yield* readLiveTransactions(testDb)).toEqual(yield* readLiveTransactions(deviceB));
            })
        );

        it.effect('#2419 keeps the money when the other device separates a merge still waiting in sync_pending', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeNewIncomeOnDeviceB;

                yield* revertOnDeviceB(deviceB);
                yield* expectSettledSeparateTransfer(deviceB, cloud);
            })
        );

        it.effect('#2417 keeps both incomes when one of two identical transfers is separated on both devices', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, mccCategoryId, accountIdOf } = yield* bootstrapTransferMccDevices;
                const seed = new TestSeedService(testDb);
                const fromAccountId = yield* accountIdOf(testDb, 'mono-from');
                const toAccountId = yield* accountIdOf(testDb, 'mono-to');
                const bankInput = (externalId: string, seconds: number) => ({
                    externalId,
                    operatedAt: new Date(OPERATED_AT.getTime() + seconds * 1000)
                });
                const entryOn = (accountId: number) => ({ accountId, amount: AMOUNT, mccCategoryId });

                yield* seed.bankPairExpense(bankInput('out-1', 0), entryOn(fromAccountId));
                yield* seed.bankPairIncome(bankInput('in-1', 1), entryOn(toAccountId));
                yield* seed.bankPairIncome(bankInput('in-2', 2), entryOn(toAccountId));
                yield* seed.bankPairExpense(bankInput('out-2', 3), entryOn(fromAccountId));
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* revertMergeOf(deviceB, 'in-2');
                yield* pushDevice(testDb, cloud);
                yield* revertMergeOf(testDb, 'in-2');
                yield* pushDevice(deviceB, cloud);
                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* pullDevice(testDb, cloud, 'device-a', { chunkSize: 1, order: 'reverse' });
                yield* refreshAndSettle(deviceB, cloud);
                yield* revertAllMerges(testDb);
                yield* refreshAndSettle(deviceB, cloud);
                yield* revertAllMerges(deviceB);
                yield* refreshAndSettle(deviceB, cloud);

                yield* expectOnBoth(deviceB, readBalances, [-2 * AMOUNT, 2 * AMOUNT]);
                yield* assertStoredBalancesMatchLedger(testDb);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect.each(DELIVERIES)(
            '#2417 keeps a separated bank row and its capture whole when the other device uploads its merge first %o',
            delivery =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* mergeDuplicateCaptureOnBoth;

                    expect(yield* readBalances(testDb)).toEqual([-AMOUNT]);
                    expect(yield* readBalances(deviceB)).toEqual([-AMOUNT]);

                    yield* separateOnDeviceA;
                    yield* pushDevice(deviceB, cloud);
                    yield* pullBeforePush(cloud, delivery);

                    const rounds = yield* refreshAndSettle(deviceB, cloud);

                    yield* expectOnBoth(deviceB, readBalances, [-2 * AMOUNT]);
                    yield* expectOnBoth(deviceB, readLiveTransactions, [standalone(null), standalone('bank-coffee')]);
                    yield* expectSettled(deviceB, rounds, 4);
                    yield* expectNothingPending(deviceB);
                })
        );

        it.effect.each(DELIVERIES)('#2416 keeps an undone refund separated when the other device merges it at the same time %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeRefundOnBoth;

                yield* expectOnBoth(
                    deviceB,
                    database => countRows(database, `transactions WHERE consolidation_parent_transaction_id IS NOT NULL`),
                    1
                );
                yield* separateOnDeviceA;
                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b', delivery, assertStoredBalancesMatchLedger(deviceB));
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);

                const rounds = yield* refreshAndSettle(deviceB, cloud);

                yield* expectOnBoth(
                    deviceB,
                    database =>
                        queryRows(
                            database,
                            `SELECT external_id AS externalId, consolidation_type AS consolidationType,
                                consolidation_parent_transaction_id IS NOT NULL AS isAbsorbed,
                                refund_auto_pair_disabled AS isAutoPairDisabled
                            FROM transactions WHERE deleted_at IS NULL ORDER BY external_id`
                        ),
                    [
                        { externalId: 'rf-expense', consolidationType: null, isAbsorbed: 0, isAutoPairDisabled: 0 },
                        { externalId: 'rf-refund-0', consolidationType: null, isAbsorbed: 0, isAutoPairDisabled: 1 }
                    ]
                );
                yield* assertStoredBalancesMatchLedger(testDb);
                yield* assertStoredBalancesMatchLedger(deviceB);
                yield* expectSettled(deviceB, rounds, 4);
                yield* expectNothingPending(deviceB);
            })
        );
    });
});
