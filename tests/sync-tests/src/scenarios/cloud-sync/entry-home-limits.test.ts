import { makeTestDbLayer } from '@budgie-at/test-kit';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    ABSORBED,
    absorbInPlace,
    bootstrapOnFromAccount,
    AMOUNT,
    applyOnDevice,
    countRows,
    deliver,
    editAmount,
    EDITED_AMOUNT,
    editRecord,
    entryAmounts,
    expectOnBoth,
    idOf,
    LIVE_PAIRS,
    mergedOnDeviceB,
    onTransactions,
    ORDERS,
    pairOnBoth,
    pullDevice,
    pushDevice,
    readBalances,
    readRecords,
    reapplyAll,
    recordNameOf,
    refreshAndSettle,
    revertAllMerges,
    splitEntry,
    syncBothWays,
    syncIdOf,
    testDb
} from '../../harness';

const SEPARATE = [-AMOUNT, AMOUNT];

const mergedOnBoth = Effect.gen(function* () {
    const devices = yield* pairOnBoth;

    yield* reapplyAll(testDb);
    yield* refreshAndSettle(devices.deviceB, devices.cloud);
    yield* expectOnBoth(devices.deviceB, database => countRows(database, LIVE_PAIRS), 1);

    return devices;
});

const expectEditedOnBoth = (devices: Effect.Success<typeof mergedOnBoth>) =>
    Effect.gen(function* () {
        const { deviceB, cloud } = devices;

        yield* syncBothWays(deviceB, cloud);
        yield* expectOnBoth(deviceB, database => entryAmounts(database, 'tx-expense'), [EDITED_AMOUNT]);
        yield* expectOnBoth(deviceB, database => countRows(database, LIVE_PAIRS), 0);
    });

const undoneByOwnDevice = (deletionFirst: boolean) =>
    Effect.gen(function* () {
        const devices = yield* mergedOnBoth;
        const { deviceB, cloud } = devices;

        cloud.pull('spy-own');
        yield* revertAllMerges(deviceB);
        yield* editAmount(deviceB, 'tx-expense');
        yield* pushDevice(deviceB, cloud);
        yield* revertAllMerges(testDb);

        const [{ records, deletions }] = cloud.pull('spy-own');
        const parts = [
            { records: [], deletions },
            { records, deletions: [] }
        ];

        for (const part of deletionFirst ? parts : [...parts].reverse()) {
            yield* applyOnDevice(testDb, structuredClone(part));
        }

        expect(yield* entryAmounts(testDb, 'tx-expense')).toEqual([EDITED_AMOUNT]);
        yield* expectEditedOnBoth(devices);
    });

describe('cloud-sync/known limits of entry homes', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('limits', it => {
        for (const delivery of ORDERS) {
            it.effect.fails(`limit 4: an edit inside a merge is lost when the undo arrives first ${JSON.stringify(delivery)}`, () =>
                Effect.gen(function* () {
                    const devices = yield* mergedOnBoth;
                    const { deviceB, cloud } = devices;

                    yield* editAmount(deviceB, 'tx-expense');
                    yield* revertAllMerges(testDb);
                    yield* pushDevice(testDb, cloud);
                    yield* pullDevice(deviceB, cloud, 'device-b', delivery);

                    expect(yield* entryAmounts(deviceB, 'tx-expense')).toEqual([EDITED_AMOUNT]);
                    yield* expectEditedOnBoth(devices);
                })
            );

            it.effect.fails(`limit 4: an edited merge is lost when it arrives over an unsent undo ${JSON.stringify(delivery)}`, () =>
                Effect.gen(function* () {
                    const devices = yield* mergedOnBoth;
                    const { deviceB, cloud } = devices;

                    yield* editAmount(deviceB, 'tx-expense');
                    yield* pushDevice(deviceB, cloud);
                    yield* revertAllMerges(testDb);
                    yield* pullDevice(testDb, cloud, 'device-a', delivery);

                    expect(yield* entryAmounts(testDb, 'tx-expense')).toEqual([EDITED_AMOUNT]);
                    yield* pushDevice(testDb, cloud);
                    yield* expectEditedOnBoth(devices);
                })
            );
        }

        it.effect.fails('limit 4: the copy uploaded with a source beats the edit made inside its merge', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, merge, expense, income } = yield* mergedOnDeviceB;

                yield* deliver(testDb, [merge, expense]);
                yield* splitEntry(testDb, 'tx-expense', [10]);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* editAmount(deviceB, 'tx-expense');
                yield* pushDevice(deviceB, cloud);
                yield* deliver(testDb, yield* readRecords(cloud, recordNameOf(income), recordNameOf(merge)));
                yield* syncBothWays(deviceB, cloud);

                yield* expectOnBoth(deviceB, database => entryAmounts(database, 'tx-expense'), [EDITED_AMOUNT]);
            })
        );

        it.effect.fails('limit 5: an own undo without an edit keeps the old entries when the merge deletion arrives first', () =>
            undoneByOwnDevice(true)
        );

        it.effect('takes the edit of the other device when the record arrives before the merge deletion', () => undoneByOwnDevice(false));

        it.effect('keeps balances agreeing when a v6.208.4 device uploads a null parent for a source it separated itself', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, merge, expense, income, oldExpense } = yield* mergedOnDeviceB;

                yield* deliver(testDb, [merge, expense, income]);
                yield* pushDevice(testDb, cloud);
                cloud.upload([editRecord(oldExpense, { comment: 'lunch' }).record]);
                yield* pullDevice(testDb, cloud, 'device-a');
                yield* syncBothWays(deviceB, cloud);

                yield* expectOnBoth(deviceB, database => countRows(database, ABSORBED), 0);
                yield* expectOnBoth(deviceB, readBalances, SEPARATE);
            })
        );

        it.effect.fails('limit 9: undoing an in-place merge before its source arrived cannot reject that source', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapOnFromAccount((seed, accountId) =>
                    Effect.gen(function* () {
                        const operatedAt = new Date('2026-07-10T12:00:00Z');

                        yield* seed.bankPairExpense({ externalId: 'bank-0', operatedAt }, { accountId, amount: AMOUNT });
                        yield* seed.bankPairExpense({ externalId: 'hand-0', operatedAt }, { accountId, amount: AMOUNT });
                    })
                );
                const typed = `transactions WHERE consolidation_type = 'MANUAL_EXPENSE_DUPLICATE' AND deleted_at IS NULL`;

                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* absorbInPlace(testDb, 'bank-0', 'hand-0', 'MANUAL_EXPENSE_DUPLICATE');
                yield* pushDevice(testDb, cloud);

                const [bank, own] = yield* readRecords(cloud, yield* syncIdOf(testDb, 'bank-0'), yield* syncIdOf(testDb, 'hand-0'));

                yield* deliver(deviceB, [bank]);

                const id = yield* idOf(deviceB, 'bank-0');

                yield* onTransactions(
                    deviceB,
                    Effect.flatMap(TransactionService, service => service.revertConsolidationByUser(id))
                );
                yield* pushDevice(deviceB, cloud);
                yield* deliver(deviceB, [own]);
                yield* syncBothWays(deviceB, cloud);

                yield* expectOnBoth(deviceB, database => countRows(database, typed), 0);
                yield* expectOnBoth(deviceB, database => countRows(database, ABSORBED), 0);
            })
        );
    });
});
