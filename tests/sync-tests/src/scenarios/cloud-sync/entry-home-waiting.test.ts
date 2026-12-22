import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { ExternalSourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import {
    ABSORBED,
    AMOUNT,
    applyOnDevice,
    converge,
    comments,
    countRows,
    deletionOf,
    deliver,
    editAmount,
    EDITED_AMOUNT,
    entryAmounts,
    expectOnBoth,
    fieldsOf,
    freshDevice,
    LIVE_PAIRS,
    mergedOnDeviceB,
    mergeElsewhereAfterUndoBeforeUpload,
    bootstrapOnFromAccount,
    mergeDuplicateCaptureOnBoth,
    onDevice,
    ORDERS,
    pullDevice,
    pushDevice,
    readBalances,
    readRecords,
    recordNameOf,
    refreshAllBalances,
    revertAllMerges,
    setComment,
    testDb
} from '../../harness';

import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

const SEPARATE = [-AMOUNT, AMOUNT];
const SIDES = ['tx-income', 'tx-expense'] as const;

const permute = (values: readonly number[]): number[][] =>
    values.length < 2
        ? [[...values]]
        : values.flatMap(value => permute(values.filter(other => other !== value)).map(rest => [value, ...rest]));

const arrivals = permute([0, 1, 2]).flatMap(order => [false, true].map(isSingle => ({ order, isSingle })));

const deliverIn = (
    database: DB,
    records: readonly SyncIncomingRecordInterface[],
    { order, isSingle }: { readonly order: readonly number[]; readonly isSingle: boolean }
) => {
    const ordered = order.flatMap(index => records.slice(index, index + 1));

    return Effect.forEach(isSingle ? ordered.map(record => [record]) : [ordered], batch => deliver(database, batch));
};

const state = (database: DB) =>
    Effect.all({
        balances: readBalances(database),
        merges: countRows(database, LIVE_PAIRS),
        pending: countRows(database, 'sync_pending')
    });

const startEmpty = Effect.gen(function* () {
    const devices = yield* mergedOnDeviceB;

    yield* resetTestDb(devices.deviceB);
    yield* deliver(devices.deviceB, devices.rest);

    return devices;
});

describe('cloud-sync/merges waiting for their sources', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('confirmation', it => {
        it.effect.each(arrivals)('shows a source separately until every claimed source names the merge %o', way =>
            Effect.gen(function* () {
                const { deviceB, merge, income, expense, oldExpense } = yield* startEmpty;

                yield* deliverIn(deviceB, [merge, oldExpense, income], way);

                expect(yield* state(deviceB)).toEqual({ balances: SEPARATE, merges: 0, pending: 1 });

                yield* deliver(deviceB, [expense]);

                expect(yield* state(deviceB)).toEqual({ balances: SEPARATE, merges: 1, pending: 0 });
                expect(yield* countRows(deviceB, 'transaction_entries WHERE original_transaction_id IS NOT NULL')).toBe(2);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('does not hide one source when the other was removed from the cloud', () =>
            Effect.gen(function* () {
                const { deviceB, merge, income } = yield* startEmpty;

                yield* deliver(deviceB, [merge, income]);
                yield* onDevice(
                    deviceB,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                expect(yield* readBalances(deviceB)).toEqual([AMOUNT]);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect.each(ORDERS)('does not trap a source behind a rejected group on the other %o', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, rest, merge, expense, income } = yield* mergedOnDeviceB;

                yield* revertAllMerges(deviceB);
                yield* pushDevice(deviceB, cloud);

                const [undone] = yield* readRecords(cloud, recordNameOf(income));

                expect(fieldsOf(undone)['rejectedGroups']).toBeDefined();
                yield* resetTestDb(deviceB);
                yield* deliver(deviceB, rest);
                yield* deliver(deviceB, [merge, expense, undone]);

                expect(yield* state(deviceB)).toMatchObject({ balances: SEPARATE, merges: 0 });
            })
        );

        it.effect.each(SIDES)('keeps a merge whose waiting source got a comment: %s', side =>
            Effect.gen(function* () {
                const { deviceB, cloud, merge, expense, income } = yield* mergedOnDeviceB;
                const [seen, late] = side === 'tx-income' ? [income, expense] : [expense, income];

                yield* setComment(testDb, side);
                yield* deliver(testDb, [merge, seen]);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* deliver(testDb, [late]);

                expect(yield* countRows(testDb, LIVE_PAIRS)).toBe(1);
                yield* converge(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => countRows(database, LIVE_PAIRS), 1);
                yield* expectOnBoth(deviceB, comments, 1);
                expect(yield* freshDevice(deviceB, cloud)).toEqual({ balances: SEPARATE, pending: 0 });
            })
        );

        it.effect('keeps an amount edited while its merge waits', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, merge, expense, income } = yield* mergedOnDeviceB;

                yield* deliver(testDb, [merge, income]);
                yield* editAmount(testDb, 'tx-income');
                yield* pushDevice(testDb, cloud);
                yield* deliver(testDb, [expense]);
                yield* converge(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => entryAmounts(database, 'tx-income'), [EDITED_AMOUNT]);
                yield* freshDevice(deviceB, cloud);

                expect(yield* entryAmounts(deviceB, 'tx-income')).toEqual([EDITED_AMOUNT]);
            })
        );

        it.effect.each(ORDERS)('keeps a rejected duplicate apart when the other device merges it %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapOnFromAccount((seed, accountId) =>
                    Effect.gen(function* () {
                        const operatedAt = new Date('2026-12-01T12:00:00Z');

                        yield* seed.bankPairExpense({ externalId: 'bank-1', operatedAt }, { accountId, amount: AMOUNT });
                        yield* seed.manualExpense({
                            accountId,
                            amount: AMOUNT,
                            operatedAt: new Date(operatedAt.getTime() + 60_000),
                            title: 'Coffee Shop',
                            externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
                        });
                    })
                );

                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* mergeElsewhereAfterUndoBeforeUpload(deviceB, cloud, delivery);

                expect(yield* countRows(testDb, ABSORBED)).toBe(0);
                yield* converge(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => countRows(database, ABSORBED), 0);
            })
        );

        it.effect('holds a merge whose source never arrives without moving money, until it is deleted', () =>
            Effect.gen(function* () {
                const { deviceB, merge, oldExpense, oldIncome } = yield* startEmpty;

                yield* deliver(deviceB, [oldExpense, oldIncome]);
                yield* deliver(deviceB, [merge]);

                expect(yield* state(deviceB)).toEqual({ balances: SEPARATE, merges: 0, pending: 1 });

                yield* applyOnDevice(deviceB, { records: [], deletions: [deletionOf(merge)] });

                expect(yield* state(deviceB)).toEqual({ balances: SEPARATE, merges: 0, pending: 0 });
            })
        );

        it.effect('does not hold a bank row back for a capture that never arrives', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeDuplicateCaptureOnBoth;

                yield* pushDevice(deviceB, cloud);
                yield* resetTestDb(deviceB);

                const [batch] = cloud.pull('device-x');
                const isCapture = (record: SyncIncomingRecordInterface) =>
                    isDefined(fieldsOf(record)['consolidationParentTransactionSyncId']);

                yield* applyOnDevice(deviceB, { ...batch, records: batch.records.filter(record => !isCapture(record)) });

                expect(yield* countRows(deviceB, `transactions WHERE external_id = 'bank-coffee'`)).toBe(1);
                expect(yield* readBalances(deviceB)).toEqual([-AMOUNT]);

                yield* applyOnDevice(deviceB, { records: batch.records.filter(isCapture), deletions: [] });

                expect(yield* countRows(deviceB, 'transaction_entries WHERE original_transaction_id IS NOT NULL')).toBe(1);
                expect(yield* readBalances(deviceB)).toEqual([-AMOUNT]);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );
    });
});
