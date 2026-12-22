import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb, TestSeedService } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import {
    absorbInPlace,
    AMOUNT,
    applyOnDevice,
    bootstrapOnFromAccount,
    bootstrapTransferMccDevices,
    countRows,
    deliver,
    duplicateIncome,
    editRecord,
    expectOnBoth,
    fieldsOf,
    freshDevice,
    insertMerge,
    LIVE_PAIRS,
    mergedOnDeviceB,
    mergeRefundByHand,
    mergeRefundOnBoth,
    ORDERS,
    pairOnBoth,
    pairSyncId,
    pullDevice,
    pushDevice,
    queryRows,
    readBalances,
    readOutboxRows,
    readRecords,
    reapplyAll,
    refundAndOtherExpenseOnBoth,
    refreshAllBalances,
    refreshAndSettle,
    removeByUser,
    revertAllMerges,
    runSql,
    seedTransferExpense,
    seedNewIncomeOnDeviceB,
    seedTransferIncome,
    setComment,
    syncBothWays,
    syncIdOf,
    testDb,
    unmergeSyncId
} from '../../harness';

import type { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import type { DB } from '@budgie/contracts';

const entriesSchema = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)));
const INNER = '12222222-2222-5222-8222-222222222222';
const OUTER = '22222222-2222-5222-8222-222222222222';
const LATER = '32222222-2222-5222-8222-222222222222';
const JULY = new Date('2026-07-10T12:00:00Z');
const REMOVALS = ['soft', 'hard'] as const;
const DATES = [
    { date: 'now', createdAt: new Date() },
    { date: 'july', createdAt: JULY }
] as const;

const liveWithId = (database: DB, syncId: string) => countRows(database, `transactions WHERE sync_id = ? AND deleted_at IS NULL`, [syncId]);

const threeSources = (extra: string) =>
    Effect.gen(function* () {
        const devices = yield* bootstrapTransferMccDevices;

        yield* seedTransferExpense(devices);
        yield* seedTransferIncome(devices, testDb);
        yield* duplicateIncome(testDb, extra);
        yield* pushDevice(testDb, devices.cloud);
        yield* pullDevice(devices.deviceB, devices.cloud, 'device-b');

        return devices;
    });

const shareInnerMerge = (deviceB: DB, cloud: FakeCloudTransport) =>
    insertMerge(testDb, { syncId: INNER, from: 'tx-expense', to: 'tx-income' }).pipe(
        Effect.andThen(pushDevice(testDb, cloud)),
        Effect.andThen(pullDevice(deviceB, cloud, 'device-b'))
    );

const deletedSourceCases = DATES.flatMap(date =>
    REMOVALS.flatMap(how =>
        ['tx-expense', 'tx-income'].flatMap(externalId => [false, true].map(isUploaded => ({ ...date, how, externalId, isUploaded })))
    )
);
const nestedCases = DATES.flatMap(date => REMOVALS.flatMap(how => [false, true].map(isUploaded => ({ ...date, how, isUploaded }))));
const outerCases = DATES.flatMap(date => [false, true].map(isUploaded => ({ ...date, isUploaded })));
const isOldUnsent = ({ date, isUploaded }: { readonly date: string; readonly isUploaded: boolean }) => date === 'july' && !isUploaded;

const expectDeletedSourceEndsMerge = ({ createdAt, how, externalId, isUploaded }: (typeof deletedSourceCases)[number]) =>
    Effect.gen(function* () {
        const { deviceB, cloud } = yield* pairOnBoth;
        const expected = [externalId === 'tx-expense' ? AMOUNT : -AMOUNT];

        yield* insertMerge(testDb, { syncId: INNER, from: 'tx-expense', to: 'tx-income', createdAt });

        if (isUploaded) {
            yield* pushDevice(testDb, cloud);
        }

        yield* removeByUser(deviceB, externalId, how);
        yield* pushDevice(deviceB, cloud);
        yield* pullDevice(testDb, cloud, 'device-a');

        expect(yield* readBalances(testDb)).toEqual(expected);
        expect(yield* liveWithId(testDb, INNER)).toBe(0);

        yield* syncBothWays(deviceB, cloud);
        yield* expectOnBoth(deviceB, readBalances, expected);
        expect(yield* freshDevice(deviceB, cloud)).toEqual({ balances: expected, pending: 0 });
    });

const seedNested = (createdAt: Date) =>
    Effect.gen(function* () {
        const devices = yield* threeSources('tx-dup');

        yield* insertMerge(testDb, { syncId: INNER, from: 'tx-expense', to: 'tx-income', createdAt });
        yield* runSql(testDb, `UPDATE transactions SET external_id = 'inner' WHERE sync_id = '${INNER}'`);

        return devices;
    });

const mergeOuter = (createdAt: Date) =>
    insertMerge(testDb, { syncId: OUTER, from: 'inner', to: 'tx-dup', createdAt }).pipe(
        Effect.andThen(runSql(testDb, `UPDATE transactions SET external_id = NULL WHERE external_id = 'inner'`))
    );

const expectDeletedInnerEndsNesting = ({ createdAt, how, isUploaded }: (typeof nestedCases)[number]) =>
    Effect.gen(function* () {
        const { deviceB, cloud } = yield* seedNested(createdAt);

        yield* mergeOuter(createdAt);

        if (isUploaded) {
            yield* pushDevice(testDb, cloud);
        }

        yield* removeByUser(deviceB, 'tx-expense', how);
        yield* pushDevice(deviceB, cloud);
        yield* pullDevice(testDb, cloud, 'device-a');

        expect(yield* readBalances(testDb)).toEqual([2 * AMOUNT]);
        yield* syncBothWays(deviceB, cloud);
        yield* expectOnBoth(deviceB, readBalances, [2 * AMOUNT]);
    });

const expectUndoneInnerEndsOuter = ({ createdAt, isUploaded }: (typeof outerCases)[number]) =>
    Effect.gen(function* () {
        const { deviceB, cloud } = yield* seedNested(createdAt);

        yield* runSql(testDb, `UPDATE transactions SET external_id = NULL WHERE external_id = 'inner'`);
        yield* pushDevice(testDb, cloud);
        yield* pullDevice(deviceB, cloud, 'device-b');
        yield* runSql(testDb, `UPDATE transactions SET external_id = 'inner' WHERE sync_id = '${INNER}'`);
        yield* mergeOuter(createdAt);

        if (isUploaded) {
            yield* pushDevice(testDb, cloud);
        }

        yield* unmergeSyncId(deviceB, INNER);
        yield* pushDevice(deviceB, cloud);
        yield* pullDevice(testDb, cloud, 'device-a');

        expect(yield* readBalances(testDb)).toEqual([-AMOUNT, 2 * AMOUNT]);
        yield* syncBothWays(deviceB, cloud);
        yield* expectOnBoth(deviceB, readBalances, [-AMOUNT, 2 * AMOUNT]);
    });

describe('cloud-sync/ending merges', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('endings', it => {
        it.effect.each(deletedSourceCases.filter(testCase => !(isOldUnsent(testCase) && testCase.externalId === 'tx-expense')))(
            'ends a generated merge whose source is deleted: $date $how $externalId uploaded=$isUploaded',
            expectDeletedSourceEndsMerge
        );

        it.effect.each(nestedCases.filter(testCase => !isOldUnsent(testCase)))(
            'ends a nested merge whose inner expense is deleted: $date $how uploaded=$isUploaded',
            expectDeletedInnerEndsNesting
        );

        it.effect.each(outerCases.filter(testCase => !isOldUnsent(testCase)))(
            'ends an outer merge whose inner merge is undone elsewhere: $date uploaded=$isUploaded',
            expectUndoneInnerEndsOuter
        );

        for (const testCase of deletedSourceCases.filter(each => isOldUnsent(each) && each.externalId === 'tx-expense')) {
            it.effect.fails(`limit 8: a never-uploaded pre-September merge counts wrongly, expense ${testCase.how} deleted`, () =>
                expectDeletedSourceEndsMerge(testCase)
            );
        }

        for (const testCase of nestedCases.filter(isOldUnsent)) {
            it.effect.fails(`limit 8: a never-uploaded pre-September nested merge counts wrongly, expense ${testCase.how} deleted`, () =>
                expectDeletedInnerEndsNesting(testCase)
            );
        }

        for (const testCase of outerCases.filter(isOldUnsent)) {
            it.effect.fails('limit 8: a never-uploaded pre-September outer merge counts wrongly once its inner merge is undone', () =>
                expectUndoneInnerEndsOuter(testCase)
            );
        }

        it.effect.each(ORDERS)('ends a merge right after the pull when a source was deleted here %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* reapplyAll(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* removeByUser(testDb, 'tx-income');
                yield* pullDevice(testDb, cloud, 'device-a', delivery);

                expect(yield* readBalances(testDb)).toEqual([-AMOUNT]);
                expect(yield* countRows(testDb, LIVE_PAIRS)).toBe(0);
                yield* pushDevice(testDb, cloud);
                expect(yield* freshDevice(deviceB, cloud, delivery)).toEqual({ balances: [-AMOUNT], pending: 0 });
            })
        );

        it.effect.each(REMOVALS)('does not keep a merge for a separated source that the user deletes: %s', how =>
            Effect.gen(function* () {
                const { deviceB, cloud, merge, expense, income } = yield* mergedOnDeviceB;

                yield* deliver(testDb, [merge, expense]);
                yield* removeByUser(testDb, 'tx-expense', how);
                yield* pushDevice(testDb, cloud);
                yield* deliver(testDb, [income]);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(yield* readBalances(deviceB)).toEqual([AMOUNT]);
                yield* syncBothWays(deviceB, cloud);
                expect(yield* freshDevice(deviceB, cloud)).toEqual({ balances: [AMOUNT], pending: 0 });
            })
        );

        it.effect('does not upload an ended merge as a parent while its newer record waits', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* shareInnerMerge(deviceB, cloud);

                const [merge] = yield* readRecords(cloud, INNER);
                const [entry, ...others] = yield* Schema.decodeEffect(entriesSchema)(String(fieldsOf(merge)['entries']));
                const entries = yield* Schema.encodeEffect(entriesSchema)([{ ...entry, categorySyncId: OUTER }, ...others]);

                yield* deliver(testDb, [editRecord(merge, { entries, comment: 'lunch' })]);
                expect(yield* countRows(testDb, 'sync_pending')).toBe(1);

                yield* removeByUser(deviceB, 'tx-income');
                yield* pushDevice(deviceB, cloud);
                yield* deliver(testDb, yield* readRecords(cloud, yield* syncIdOf(testDb, 'tx-income')));

                expect(yield* liveWithId(testDb, INNER)).toBe(0);
                expect(yield* countRows(testDb, 'sync_pending')).toBe(0);
                yield* pushDevice(testDb, cloud);
                expect(yield* freshDevice(deviceB, cloud)).toEqual({ balances: [-AMOUNT], pending: 0 });
            })
        );

        it.effect('does not read a merge that sync ends here as an undo of the merge that follows', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* threeSources('s2');

                yield* duplicateIncome(testDb, 's3');
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* shareInnerMerge(deviceB, cloud);
                yield* unmergeSyncId(testDb, INNER);
                yield* insertMerge(testDb, { syncId: OUTER, from: 'tx-expense', to: 's2' });
                yield* unmergeSyncId(deviceB, INNER);
                yield* removeByUser(deviceB, 'tx-income');
                yield* removeByUser(deviceB, 's2');
                yield* insertMerge(deviceB, { syncId: LATER, from: 'tx-expense', to: 's3' });
                yield* setComment(deviceB, 's3');
                yield* pushDevice(deviceB, cloud);
                yield* deliver(testDb, yield* readRecords(cloud, yield* syncIdOf(testDb, 's2')));
                yield* pullDevice(testDb, cloud, 'device-a');

                expect(yield* liveWithId(testDb, LATER)).toBe(1);
                yield* syncBothWays(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => liveWithId(database, LATER), 1);
            })
        );

        it.effect.each(ORDERS)('lets the uploaded one of two competing generated merges win right after the pull %o', delivery =>
            Effect.gen(function* () {
                const devices = yield* seedNewIncomeOnDeviceB;
                const { deviceB, cloud } = devices;

                yield* seedTransferIncome(devices, testDb);
                yield* runSql(deviceB, `UPDATE transaction_entries SET external_id = 'tx-other' WHERE external_id = 'tx-income'`);
                yield* runSql(deviceB, `UPDATE transactions SET external_id = 'tx-other' WHERE external_id = 'tx-income'`);

                for (const database of [testDb, deviceB]) {
                    yield* reapplyAll(database);
                    yield* refreshAllBalances(database);
                }

                const winner = yield* pairSyncId(testDb);

                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);

                expect(yield* pairSyncId(deviceB)).toBe(winner);
                expect(yield* countRows(deviceB, LIVE_PAIRS)).toBe(1);
                expect(yield* readBalances(deviceB)).toEqual([-AMOUNT, 2 * AMOUNT]);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('leaves no parent change behind when a source moves to the merge of the other device', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* threeSources('s2');

                yield* insertMerge(testDb, { syncId: INNER, from: 'tx-expense', to: 'tx-income' });
                yield* insertMerge(deviceB, { syncId: OUTER, from: 'tx-expense', to: 's2' });
                yield* pushDevice(deviceB, cloud);

                const expense = yield* syncIdOf(testDb, 'tx-expense');
                const [merge, moved, partner] = yield* readRecords(cloud, OUTER, expense, yield* syncIdOf(deviceB, 's2'));

                yield* deliver(testDb, [merge, moved]);
                yield* deliver(testDb, [partner]);

                expect(yield* liveWithId(testDb, OUTER)).toBe(1);
                const queued = yield* readOutboxRows(testDb);

                expect(queued.filter(row => row.syncId === expense && row.changedColumns.includes('consolidation_parent'))).toEqual([]);
                yield* syncBothWays(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => liveWithId(database, OUTER), 1);
                yield* expectOnBoth(deviceB, database => liveWithId(database, INNER), 0);
            })
        );

        it.effect.each([[['M', 'S1', 'S3']], [['M', 'S1'], ['S3']], [['S1', 'M'], ['S3']], [['S3'], ['M', 'S1']], [['S1'], ['S3'], ['M']]])(
            'keeps a real undo while its source is separated %j',
            steps =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* threeSources('s3');

                    yield* shareInnerMerge(deviceB, cloud);
                    yield* unmergeSyncId(testDb, INNER);
                    yield* unmergeSyncId(deviceB, INNER);
                    yield* insertMerge(deviceB, { syncId: OUTER, from: 'tx-expense', to: 's3' });
                    yield* pushDevice(deviceB, cloud);

                    const [merge, expense, partner] = yield* readRecords(
                        cloud,
                        OUTER,
                        yield* syncIdOf(testDb, 'tx-expense'),
                        yield* syncIdOf(deviceB, 's3')
                    );
                    const named = new Map([
                        ['M', merge],
                        ['S1', expense],
                        ['S3', partner]
                    ]);

                    for (const step of steps) {
                        yield* deliver(
                            testDb,
                            step.flatMap(name => named.get(name) ?? [])
                        );
                    }

                    expect(
                        yield* countRows(
                            testDb,
                            `transactions WHERE external_id = 'tx-expense' AND consolidation_parent_transaction_id IS NOT NULL`
                        )
                    ).toBe(0);
                    yield* syncBothWays(deviceB, cloud);
                    yield* expectOnBoth(deviceB, database => countRows(database, LIVE_PAIRS), 0);
                    yield* expectOnBoth(deviceB, readBalances, [-AMOUNT, 2 * AMOUNT]);
                })
        );

        it.effect.each(REMOVALS)('does not read an in-place merge ended by a deletion elsewhere as an undo of the next one: %s', how =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundAndOtherExpenseOnBoth;
                const onOther = `transactions WHERE external_id = 'rf-refund-0' AND consolidation_parent_transaction_id =
                    (SELECT id FROM transactions WHERE external_id = 'other-expense')`;

                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                const name = yield* syncIdOf(testDb, 'rf-expense');

                yield* mergeRefundByHand(testDb);
                yield* removeByUser(deviceB, 'rf-expense', how);
                yield* mergeRefundByHand(deviceB, 'other-expense');
                yield* pushDevice(deviceB, cloud);

                const [batch] = cloud.pull('spy-expense');

                yield* applyOnDevice(testDb, {
                    records: batch.records.filter(record => fieldsOf(record)['externalId'] === 'rf-expense'),
                    deletions: batch.deletions.filter(deletion => deletion.recordName === name)
                });
                yield* pullDevice(testDb, cloud, 'device-a');

                expect(yield* countRows(testDb, onOther)).toBe(1);
                yield* syncBothWays(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => countRows(database, onOther), 1);
            })
        );

        it.effect.each(ORDERS.flatMap(delivery => ['remerge', 'undo'].map(kind => ({ delivery, kind }))))(
            'ends a refused refund merge, not only its source %o',
            ({ delivery, kind }) =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* mergeRefundOnBoth;
                    const [{ accountId }] = yield* queryRows<{ readonly accountId: number }>(
                        testDb,
                        `SELECT account_id AS accountId FROM transaction_entries LIMIT 1`
                    );
                    const refunds = `transactions WHERE consolidation_type = 'REFUND'`;

                    yield* new TestSeedService(testDb).bankPairExpense(
                        { externalId: 'other-expense', operatedAt: new Date('2026-01-01T10:00:00Z') },
                        { accountId, amount: 60 * AMOUNT }
                    );
                    yield* refreshAndSettle(deviceB, cloud);
                    yield* revertAllMerges(testDb);
                    yield* revertAllMerges(deviceB);
                    yield* pushDevice(deviceB, cloud);
                    yield* runSql(deviceB, `UPDATE transactions SET refund_auto_pair_disabled = 0 WHERE external_id = 'rf-refund-0'`);
                    yield* mergeRefundByHand(deviceB, 'other-expense');
                    yield* pushDevice(deviceB, cloud);

                    if (kind === 'remerge') {
                        yield* mergeRefundByHand(testDb);
                    }

                    yield* pullDevice(testDb, cloud, 'device-a', delivery);

                    expect(yield* countRows(testDb, refunds)).toBe(kind === 'remerge' ? 1 : 0);
                    yield* refreshAndSettle(deviceB, cloud);
                    yield* expectOnBoth(deviceB, readOutboxRows, []);
                    yield* expectOnBoth(deviceB, database => countRows(database, refunds), kind === 'remerge' ? 1 : 0);
                })
        );

        it.effect('keeps two in-place merges that swapped their sources elsewhere', () =>
            Effect.gen(function* () {
                const permute = <T>(values: readonly T[]): T[][] =>
                    values.length < 2
                        ? [[...values]]
                        : values.flatMap(value => permute(values.filter(other => other !== value)).map(rest => [value, ...rest]));
                const captureNames = ['bank-0', 'bank-1', 'hand-0', 'hand-1'];
                const duplicates = `transactions WHERE consolidation_type = 'MANUAL_EXPENSE_DUPLICATE' AND deleted_at IS NULL`;

                for (const order of permute(captureNames)) {
                    yield* resetTestDb(testDb);

                    const { deviceB, cloud } = yield* bootstrapOnFromAccount((seed, accountId) =>
                        Effect.forEach([...captureNames.entries()], ([index, externalId]) => {
                            const operatedAt = new Date(JULY.getTime() + (index % 2) * 86_400_000);

                            return seed.bankPairExpense({ externalId, operatedAt }, { accountId, amount: AMOUNT });
                        })
                    );

                    yield* absorbInPlace(testDb, 'bank-0', 'hand-0', 'MANUAL_EXPENSE_DUPLICATE');
                    yield* absorbInPlace(testDb, 'bank-1', 'hand-1', 'MANUAL_EXPENSE_DUPLICATE');
                    yield* pushDevice(testDb, cloud);
                    yield* pullDevice(deviceB, cloud, 'device-b');
                    yield* revertAllMerges(deviceB);
                    yield* absorbInPlace(deviceB, 'bank-0', 'hand-1', 'MANUAL_EXPENSE_DUPLICATE');
                    yield* absorbInPlace(deviceB, 'bank-1', 'hand-0', 'MANUAL_EXPENSE_DUPLICATE');
                    yield* pushDevice(deviceB, cloud);

                    const expected = yield* readBalances(deviceB);

                    for (const externalId of order) {
                        yield* deliver(testDb, yield* readRecords(cloud, yield* syncIdOf(testDb, externalId)));
                    }

                    expect({ order, count: yield* countRows(testDb, duplicates) }).toEqual({ order, count: 2 });
                    expect({ order, balances: yield* readBalances(testDb) }).toEqual({ order, balances: expected });
                    yield* syncBothWays(deviceB, cloud);
                    yield* expectOnBoth(deviceB, database => countRows(database, duplicates), 2);
                    yield* resetTestDb(deviceB);
                }
            })
        );

        it.effect('does not turn a queued deletion of a merge into a save', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* reapplyAll(testDb);
                yield* refreshAndSettle(deviceB, cloud);

                const name = yield* pairSyncId(testDb);

                yield* runSql(
                    testDb,
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                    SELECT 'Transaction', sync_zone, sync_id, 'DELETE', '[]' FROM transactions WHERE sync_id = ?`,
                    [name]
                );

                const [merge] = yield* readRecords(cloud, name);

                yield* deliver(testDb, [editRecord(merge, { comment: 'lunch' })]);

                expect(yield* queryRows(testDb, `SELECT operation FROM sync_outbox WHERE sync_id = ?`, [name])).toEqual([
                    { operation: 'DELETE' }
                ]);
            })
        );
    });
});
