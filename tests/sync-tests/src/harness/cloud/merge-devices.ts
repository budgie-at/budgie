import { assertStoredBalancesMatchLedger, resetTestDb } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isNotEmptyArray } from '@rnw-community/shared';

import { testDb } from '../scenario/test-db';

import { onDevice, pullDevice, pushDevice } from './apply-harness';
import { bootstrapDevices, pullWithAutomation, refreshAndSettle } from './automation-harness';
import { AMOUNT, editsOf, readsOf } from './merge-edits';
import { openRecord } from './merge-records';
import { queryRows } from './share-harness';

import type { FakeCloudDeliveryOptionsInterface } from './fake-cloud-delivery-options.interface';
import type { FakeCloudTransport } from './fake-cloud-transport';
import type { SyncApplyBatchInterface, SyncIncomingRecordInterface } from '@budgie/cloud-sync';
import type { DB, Db } from '@budgie/contracts';

type Device = ReturnType<typeof openDevice>;
type Devices = ReturnType<typeof openDevices>;
type State = Effect.Success<Device['state']>;

export interface MergeCaseInterface {
    readonly name: string;
    readonly start: Effect.Effect<Devices, unknown, Db>;
    readonly steps: (devices: Devices, delivery: (typeof ORDERS)[number]) => readonly Effect.Effect<unknown, unknown, Db>[];
}

export const ORDERS = [
    {},
    { chunkSize: 1, order: 'upload' },
    { chunkSize: 1, order: 'reverse' },
    { chunkSize: 1, order: 'shuffled' }
] as const;

export const separate = (balances: readonly number[]) => ({ balances: [...balances], links: [], merges: [] });
export const SEPARATE = separate([-AMOUNT, AMOUNT]);
export const PAIRED = {
    balances: [-AMOUNT, AMOUNT],
    links: ['tx-expense > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'],
    merges: ['TRANSFER_PAIR']
};
export const REFUNDED = { links: ['rf-refund-0 > rf-expense'], merges: ['REFUND'] };

let spies = 0;

export const openDevice = (database: DB, other: DB, cloud: FakeCloudTransport, deviceId: string) => {
    const spy = Effect.sync(() => {
        spies += 1;

        return cloud.pull(`spy-${spies}`)[0];
    });
    const syncIdOf = (label: string) =>
        Effect.map(
            Effect.forEach([database, other], each =>
                queryRows<{ readonly syncId: string }>(
                    each,
                    `SELECT sync_id AS syncId FROM transactions WHERE external_id = ? OR sync_id = ? OR (consolidation_type = ? AND deleted_at IS NULL)
                    UNION SELECT sync_id FROM tags WHERE title = ?`,
                    [label, label, label, label]
                )
            ),
            rows => rows.flat().at(0)?.syncId ?? label
        );
    const apply = (batch: SyncApplyBatchInterface) =>
        onDevice(
            database,
            Effect.flatMap(SyncApplyService, service => service.apply(structuredClone(batch)))
        ).pipe(Effect.tap(assertStoredBalancesMatchLedger(database)));
    const pick = ({ records, deletions }: SyncApplyBatchInterface, labels: readonly string[], isPicked = true) =>
        Effect.map(Effect.forEach(labels, syncIdOf), names => ({
            records: [...records]
                .sort((left, right) => names.indexOf(openRecord(left).recordName) - names.indexOf(openRecord(right).recordName))
                .filter(record => names.includes(openRecord(record).recordName) === isPicked),
            deletions: deletions.filter(({ recordName }) => names.includes(recordName) === isPicked)
        }));
    const latest = (...labels: readonly string[]) =>
        Effect.gen(function* () {
            const batch = yield* pick(yield* spy, labels);

            expect([...batch.records, ...batch.deletions]).toHaveLength(labels.length);

            return batch;
        });
    const pullPicked = (labels: readonly string[], isPicked: boolean) =>
        Effect.forEach(cloud.pull(deviceId), batch => Effect.flatMap(pick(batch, labels, isPicked), apply));

    return {
        ...readsOf(database),
        ...editsOf(database),
        database,
        syncIdOf,
        apply,
        deliver: (...records: readonly SyncIncomingRecordInterface[]) => apply({ records, deletions: [] }),
        records: (...labels: readonly string[]) => Effect.map(latest(...labels), ({ records }) => records),
        reset: resetTestDb(database),
        matchesLedger: assertStoredBalancesMatchLedger(database),
        push: pushDevice(database, cloud),
        pull: (delivery: FakeCloudDeliveryOptionsInterface = {}) => pullDevice(database, cloud, deviceId, delivery),
        pullUnfinished: onDevice(
            database,
            Effect.flatMap(SyncApplyService, service => Effect.forEach(cloud.pull(deviceId), batch => service.apply(batch, true)))
        ),
        finishPull: (onPage: Effect.Effect<void, unknown, Db>) =>
            onDevice(
                database,
                Effect.flatMap(SyncApplyService, service => service.applyAwaited([PERSONAL_SYNC_ZONE], () => onPage))
            ),
        sync: (delivery: FakeCloudDeliveryOptionsInterface = {}) =>
            pullWithAutomation(database, cloud, deviceId, delivery, assertStoredBalancesMatchLedger(database)),
        pullOnly: (...labels: readonly string[]) => Effect.suspend(() => pullPicked(labels, true)),
        pullWithout: (...labels: readonly string[]) => Effect.suspend(() => pullPicked(labels, false)),
        receive: (...labels: readonly string[]) => Effect.flatMap(latest(...labels), apply),
        receiveAll: Effect.flatMap(spy, apply),
        resume: onDevice(
            database,
            Effect.flatMap(SyncApplyService, service => service.resume())
        ),
        startWithoutTransactions: resetTestDb(database).pipe(
            Effect.andThen(spy),
            Effect.flatMap(({ records }) =>
                apply({ records: records.filter(record => openRecord(record).recordType !== 'Transaction'), deletions: [] })
            )
        ),
        startAgain: (delivery: FakeCloudDeliveryOptionsInterface = { chunkSize: 1 }) =>
            Effect.gen(function* () {
                spies += 1;
                yield* resetTestDb(database);
                yield* pullDevice(database, cloud, `fresh-${spies}`, delivery);
            })
    };
};

const openDevices = (deviceB: DB, cloud: FakeCloudTransport) => {
    const phone = openDevice(testDb, deviceB, cloud, 'device-a');
    const tablet = openDevice(deviceB, testDb, cloud, 'device-b');
    const both = <A, E>(on: (device: Device) => Effect.Effect<A, E, Db>) => Effect.forEach([phone, tablet], on);
    const settle = Effect.map(refreshAndSettle(deviceB, cloud), rounds => void expect(rounds).toBeLessThanOrEqual(4));
    const exchange = Effect.forEach([1, 2, 3, 4], () => Effect.all([phone.push, tablet.pull(), tablet.push, phone.pull()]), {
        discard: true
    });
    const expectEverywhere = (expected: Partial<State>, delivery?: FakeCloudDeliveryOptionsInterface) =>
        Effect.gen(function* () {
            const clean = { pending: 0, outbox: [], hollow: 0, entriesOfDeleted: 0 };
            for (const _round of [1, 2, 3, 4, 5]) {
                yield* Effect.all([phone.push, tablet.pull(), tablet.push, phone.pull()]);
                expect([(yield* phone.state).outbox, (yield* tablet.state).outbox]).toEqual([[], []]);
            }

            const end = yield* phone.state;

            expect(end).toMatchObject({ ...clean, ...expected });
            expect(yield* tablet.state).toEqual(end);
            yield* both(device => device.matchesLedger);
            yield* tablet.startAgain(delivery);
            expect(yield* tablet.state).toEqual(end);
            yield* tablet.matchesLedger;
        });

    return {
        phone,
        tablet,
        cloud,
        both,
        settle,
        exchange,
        settled: (expected: Partial<State> = {}, delivery?: FakeCloudDeliveryOptionsInterface) =>
            Effect.andThen(settle, expectEverywhere(expected, delivery)),
        exchanged: (expected: Partial<State> = {}, delivery?: FakeCloudDeliveryOptionsInterface) =>
            Effect.andThen(exchange, expectEverywhere(expected, delivery))
    };
};

export const startWith = (seedOnPhone: (device: ReturnType<typeof editsOf>) => readonly Effect.Effect<unknown, unknown, Db>[]) =>
    Effect.gen(function* () {
        const { deviceB, cloud } = yield* bootstrapDevices(seed =>
            Effect.andThen(
                seed.accountPair(),
                Effect.andThen(
                    Effect.forEach(seedOnPhone(editsOf(testDb)), step => step),
                    editsOf(testDb).refresh
                )
            )
        );

        return openDevices(deviceB, cloud);
    });

export const pair = startWith(device => [
    device.bank('tx-expense', { mcc: '4829' }),
    device.bank('tx-income', { mcc: '4829', seconds: 5 })
]);

export const pairMergedOnTablet = pair.pipe(Effect.tap(({ tablet }) => Effect.andThen(tablet.merge, tablet.push)));

export const incomeOnTablet = startWith(device => [device.bank('tx-expense', { mcc: '4829' })]).pipe(
    Effect.tap(({ tablet }) => tablet.bank('tx-income', { mcc: '4829', seconds: 5 }))
);

export const incomeMergedOnTablet = incomeOnTablet.pipe(Effect.tap(({ tablet }) => Effect.andThen(tablet.merge, tablet.push)));

export const refundsOf = (expenseAmount: number, refundAmounts: readonly number[], refundTitles?: readonly string[]) =>
    startWith(device => [
        Effect.flatMap(device.accountId(), accountId =>
            device.seed.refundedExpense({
                accountId,
                expenseAmount: expenseAmount * AMOUNT,
                refundAmounts: refundAmounts.map(amount => amount * AMOUNT),
                title: 'StoreX',
                ...(isNotEmptyArray(refundTitles) && { refundTitles })
            })
        ),
        device.bank('other-expense', { seconds: -285 * 86_400, amount: 60 * AMOUNT })
    ]);

export const refund = refundsOf(50, [50]);

export const mergedOnBoth = (start: MergeCaseInterface['start']) => start.pipe(Effect.tap(({ both }) => both(device => device.merge)));

export const refundMerged = mergedOnBoth(refund);

export const captureMerged = mergedOnBoth(startWith(device => [device.bank('bank-0'), device.capture(60)]));

export const runCase = ({ start, steps }: MergeCaseInterface, delivery: (typeof ORDERS)[number]) =>
    Effect.gen(function* () {
        const devices = yield* start;

        yield* Effect.forEach(steps(devices, delivery), step => step);
    });

export const permute = <T>(values: readonly T[]): T[][] =>
    values.length < 2
        ? [[...values]]
        : values.flatMap(value => permute(values.filter(each => each !== value)).map(rest => [value, ...rest]));
