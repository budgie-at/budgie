import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb, TestSeedService } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import {
    absorbInPlace,
    AMOUNT,
    applyOnDevice,
    byExternalId,
    countRows,
    deliver,
    editAmount,
    EDITED_AMOUNT,
    editRecord,
    entryAmounts,
    expectOnBoth,
    fieldsOf,
    forgetUpload,
    freshDevice,
    idOf,
    LIVE_PAIRS,
    mergedOnDeviceB,
    mergeElsewhereAfterUndoBeforeUpload,
    refundedExpenseOnBoth,
    mergeRefundByHand,
    mergeRefundOnBoth,
    onDevice,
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
    refreshAllBalances,
    refreshAndSettle,
    revertAllMerges,
    runSql,
    setComment,
    splitEntry,
    syncBothWays,
    syncIdOf,
    testDb
} from '../../harness';

import type { DB } from '@budgie/contracts';

const SEPARATE = [-AMOUNT, AMOUNT];
const SPLIT = [4_000_000, 6_000_000];
const entriesSchema = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)));

const onlyRevision = (database: DB, externalId: string | null) =>
    queryRows<{ readonly revision: number }>(
        database,
        `SELECT sync_revision AS revision FROM sync_outbox WHERE sync_id =
        (SELECT sync_id FROM transactions WHERE ${externalId === null ? "consolidation_type = 'TRANSFER_PAIR'" : `external_id = '${externalId}'`})`
    ).pipe(Effect.map(([row]) => row.revision));

const categoriesOf = (database: DB, externalId: string) =>
    queryRows<{ readonly syncId: string | null }>(
        database,
        `SELECT c.sync_id AS syncId FROM transaction_entries e LEFT JOIN categories c ON c.id = e.category_id
        WHERE COALESCE(e.original_transaction_id, e.transaction_id) = ${byExternalId(externalId)}`
    ).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId)));

const chooseCategory = (database: DB) =>
    Effect.gen(function* () {
        const [category] = yield* queryRows<{ readonly id: number; readonly syncId: string }>(
            database,
            `SELECT id, sync_id AS syncId FROM categories ORDER BY sync_id LIMIT 1`
        );

        yield* runSql(
            database,
            `UPDATE transaction_entries SET category_id = ?, category_source = 'USER' WHERE transaction_id = ${byExternalId('tx-expense')}`,
            [category.id]
        );

        return category.syncId;
    });

const settledRefund = Effect.gen(function* () {
    const devices = yield* mergeRefundOnBoth;

    yield* refreshAndSettle(devices.deviceB, devices.cloud);

    return devices;
});

describe('cloud-sync/entries of merged transactions', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('entries', it => {
        it.effect.each(ORDERS)('keeps the money right after every batch of a merge and of its undo %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;
                const applyEach = Effect.suspend(() =>
                    Effect.forEach(cloud.pull('device-a', delivery), batch =>
                        Effect.gen(function* () {
                            yield* applyOnDevice(testDb, batch);
                            yield* assertStoredBalancesMatchLedger(testDb);
                            expect(yield* readBalances(testDb)).toEqual(SEPARATE);
                        })
                    )
                );

                yield* reapplyAll(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* applyEach;
                yield* revertAllMerges(deviceB);
                yield* pushDevice(deviceB, cloud);

                yield* applyEach;

                yield* refreshAndSettle(deviceB, cloud);
                expect(yield* freshDevice(deviceB, cloud, delivery)).toEqual({ balances: SEPARATE, pending: 0 });
            })
        );

        it.effect.each(ORDERS)('lets a split follow its entry into the merge %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* reapplyAll(deviceB);
                yield* splitEntry(testDb, 'tx-expense', [6, 4]);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);
                yield* revertAllMerges(deviceB);

                expect(yield* entryAmounts(deviceB, 'tx-expense')).toEqual(SPLIT);
                yield* refreshAndSettle(deviceB, cloud);
                yield* expectOnBoth(deviceB, readBalances, SEPARATE);
            })
        );

        it.effect.each([true, false])('does not double a split made after both devices undid the merge, deletion first %s', deletionFirst =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* refreshAndSettle(deviceB, cloud);
                yield* revertAllMerges(testDb);
                yield* pushDevice(testDb, cloud);
                yield* revertAllMerges(deviceB);
                yield* splitEntry(deviceB, 'tx-expense', [6, 4]);

                const [{ records, deletions }] = cloud.pull('device-b');
                const parts = [
                    { records: [], deletions },
                    { records, deletions: [] }
                ];

                for (const part of deletionFirst ? parts : [...parts].reverse()) {
                    yield* applyOnDevice(deviceB, part);
                }

                expect(yield* entryAmounts(deviceB, 'tx-expense')).toEqual(SPLIT);
                yield* refreshAndSettle(deviceB, cloud);
                expect(yield* entryAmounts(testDb, 'tx-expense')).toEqual(SPLIT);
            })
        );

        it.effect.each(ORDERS)('keeps an amount changed in place after both devices undid the merge %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* settledRefund;

                yield* revertAllMerges(testDb);
                yield* revertAllMerges(deviceB);
                yield* pushDevice(testDb, cloud);
                yield* editAmount(deviceB, 'rf-refund-0');
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);

                expect(yield* entryAmounts(deviceB, 'rf-refund-0')).toEqual([EDITED_AMOUNT]);
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a', delivery);
                expect(yield* entryAmounts(testDb, 'rf-refund-0')).toEqual([EDITED_AMOUNT]);
            })
        );

        it.effect.each(ORDERS)('takes the hand merge of a refund never uploaded here %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundedExpenseOnBoth(50 * AMOUNT);
                const refunds = `transactions WHERE consolidation_type = 'REFUND'`;

                yield* forgetUpload(testDb);
                yield* mergeRefundByHand(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a', delivery);

                expect(yield* countRows(testDb, refunds)).toBe(1);
                yield* refreshAndSettle(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => countRows(database, refunds), 1);
                yield* expectOnBoth(deviceB, readOutboxRows, []);
            })
        );

        it.effect.each(ORDERS)('takes the generated merge of the other device for a pair never uploaded here %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* forgetUpload(testDb);
                yield* reapplyAll(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a', delivery);

                expect(yield* countRows(testDb, LIVE_PAIRS)).toBe(1);
                expect(yield* readBalances(testDb)).toEqual(SEPARATE);
                expect(yield* countRows(testDb, 'sync_pending')).toBe(0);
                yield* refreshAndSettle(deviceB, cloud);
                yield* expectOnBoth(deviceB, readOutboxRows, []);
            })
        );

        it.effect.each(ORDERS)('keeps a pair merged and undone before its first upload separate %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* mergeElsewhereAfterUndoBeforeUpload(deviceB, cloud, delivery);
                yield* refreshAndSettle(deviceB, cloud);

                yield* expectOnBoth(deviceB, database => countRows(database, LIVE_PAIRS), 0);
                yield* expectOnBoth(deviceB, readBalances, SEPARATE);
            })
        );

        it.effect.each(['split', 'category'] as const)('takes the edit of the other device on an untouched import: %s', kind =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* forgetUpload(testDb);

                const chosen = kind === 'category' ? yield* chooseCategory(deviceB) : null;

                if (kind === 'split') {
                    yield* splitEntry(deviceB, 'tx-expense', [6, 4]);
                }

                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');
                yield* syncBothWays(deviceB, cloud);

                if (kind === 'split') {
                    yield* expectOnBoth(deviceB, database => entryAmounts(database, 'tx-expense'), SPLIT);
                } else {
                    yield* expectOnBoth(deviceB, database => categoriesOf(database, 'tx-expense'), [chosen]);
                }
            })
        );

        it.effect('keeps a category chosen here before the first upload', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* forgetUpload(testDb);

                const chosen = yield* chooseCategory(testDb);

                yield* pullDevice(testDb, cloud, 'device-a');
                yield* setComment(deviceB, 'tx-expense');
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');
                yield* syncBothWays(deviceB, cloud);

                yield* expectOnBoth(deviceB, database => categoriesOf(database, 'tx-expense'), [chosen]);
            })
        );

        it.effect('does not match two equal server entries to one local entry', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* splitEntry(testDb, 'tx-expense', [5, 3]);
                yield* forgetUpload(testDb);
                yield* splitEntry(deviceB, 'tx-expense', [5, 5]);
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');

                expect([
                    [5_000_000, 5_000_000],
                    [3_000_000, 5_000_000]
                ]).toContainEqual(yield* entryAmounts(testDb, 'tx-expense'));
                yield* syncBothWays(deviceB, cloud);
            })
        );

        it.effect('takes a removed absorbed entry out of the cloud too', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundedExpenseOnBoth(50 * AMOUNT);

                yield* splitEntry(testDb, 'rf-refund-0', [19, 1]);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* absorbInPlace(deviceB, 'rf-expense', 'rf-refund-0', 'REFUND');
                yield* pushDevice(deviceB, cloud);

                const name = yield* syncIdOf(testDb, 'rf-expense');
                const entryCount = readRecords(cloud, name).pipe(
                    Effect.flatMap(([record]) => Schema.decodeEffect(entriesSchema)(String(fieldsOf(record)['entries']))),
                    Effect.map(rows => rows.length)
                );

                expect(yield* entryCount).toBe(3);
                yield* runSql(testDb, `DELETE FROM transaction_entries WHERE amount = 1000000`);
                yield* refreshAllBalances(testDb);
                yield* pullDevice(testDb, cloud, 'device-a');
                yield* pushDevice(testDb, cloud);
                expect(yield* entryCount).toBe(2);
            })
        );

        it.effect('takes over the edited copy of a merge that this device made too', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;
                const chosen = yield* chooseCategory(deviceB);

                yield* reapplyAll(deviceB);
                yield* pushDevice(deviceB, cloud);

                const name = yield* pairSyncId(deviceB);

                yield* reapplyAll(testDb);
                expect(yield* categoriesOf(testDb, 'tx-expense')).not.toEqual([chosen]);
                yield* deliver(testDb, yield* readRecords(cloud, name));
                expect(yield* categoriesOf(testDb, 'tx-expense')).toEqual([chosen]);
                yield* pushDevice(testDb, cloud);
                yield* syncBothWays(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => categoriesOf(database, 'tx-expense'), [chosen]);
            })
        );

        it.effect('does not let an old copy beat a newer record of its source', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, merge, oldExpense } = yield* mergedOnDeviceB;

                yield* reapplyAll(testDb);
                yield* pushDevice(testDb, cloud);

                const [entry] = yield* Schema.decodeEffect(entriesSchema)(String(fieldsOf(oldExpense)['entries']));
                const entries = yield* Schema.encodeEffect(entriesSchema)([{ ...entry, amount: EDITED_AMOUNT }]);
                const newer = editRecord(oldExpense, { entries });

                yield* deliver(testDb, [newer]);
                expect(yield* entryAmounts(testDb, 'tx-expense')).toEqual([EDITED_AMOUNT]);
                yield* deliver(testDb, [editRecord(merge, { comment: 'lunch' })]);
                expect(yield* entryAmounts(testDb, 'tx-expense')).toEqual([EDITED_AMOUNT]);
                expect(yield* countRows(deviceB, LIVE_PAIRS)).toBe(1);
            })
        );

        it.effect('keeps the unsent edit of an absorbed entry when the merge gets a comment', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundedExpenseOnBoth(50 * AMOUNT);

                yield* mergeRefundByHand(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* editAmount(testDb, 'rf-refund-0');
                yield* setComment(deviceB, 'rf-expense');
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');

                expect(yield* entryAmounts(testDb, 'rf-refund-0')).toEqual([EDITED_AMOUNT]);
                yield* syncBothWays(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => entryAmounts(database, 'rf-refund-0'), [EDITED_AMOUNT]);
            })
        );

        it.effect.each(ORDERS)('does not undo an edit of the other device by merging without editing %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;
                const entryIds = (database: DB) =>
                    queryRows<{ readonly syncId: string }>(
                        database,
                        `SELECT sync_id AS syncId FROM transaction_entries
                        WHERE COALESCE(original_transaction_id, transaction_id) = ${byExternalId('tx-expense')} ORDER BY 1`
                    );

                yield* splitEntry(testDb, 'tx-expense', [6, 4]);
                yield* reapplyAll(testDb);

                const expected = yield* entryIds(testDb);

                yield* reapplyAll(deviceB);
                yield* refreshAllBalances(deviceB);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);
                expect(yield* entryIds(deviceB)).toEqual(expected);
                yield* refreshAndSettle(deviceB, cloud);
                expect(yield* entryIds(testDb)).toEqual(expected);
                yield* expectOnBoth(deviceB, readOutboxRows, []);
            })
        );

        it.effect.each([
            { first: 'tx-expense', last: 'tx-income' },
            { first: 'tx-income', last: 'tx-expense' }
        ])('does not count the end of a merge by sync as an edit %o', ({ first, last }) =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;
                const amounts = (database: DB) => Effect.all([entryAmounts(database, 'tx-expense'), entryAmounts(database, 'tx-income')]);

                yield* reapplyAll(testDb);
                yield* refreshAndSettle(deviceB, cloud);
                cloud.pull('spy-end');

                const merge = yield* pairSyncId(testDb);

                yield* revertAllMerges(deviceB);
                yield* editAmount(deviceB, 'tx-expense');
                yield* editAmount(deviceB, 'tx-income');
                yield* pushDevice(deviceB, cloud);

                const [batch] = cloud.pull('spy-end');
                const only = (name: string) => ({
                    records: batch.records.filter(record => JSON.stringify(record).includes(`"recordName":"${name}"`)),
                    deletions: []
                });

                yield* applyOnDevice(testDb, only(yield* syncIdOf(testDb, first)));
                yield* applyOnDevice(testDb, { records: [], deletions: batch.deletions.filter(({ recordName }) => recordName === merge) });
                yield* applyOnDevice(testDb, only(yield* syncIdOf(testDb, last)));

                expect(yield* amounts(testDb)).toEqual([[EDITED_AMOUNT], [EDITED_AMOUNT]]);
                yield* refreshAndSettle(deviceB, cloud);
                yield* expectOnBoth(deviceB, amounts, [[EDITED_AMOUNT], [EDITED_AMOUNT]]);
            })
        );

        it.effect.each(ORDERS)('does not bring back the type of an undone refund with an unrelated edit %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* settledRefund;
                const typed = 'transactions WHERE consolidation_type IS NOT NULL OR consolidation_parent_transaction_id IS NOT NULL';

                yield* revertAllMerges(deviceB);
                yield* setComment(testDb, 'rf-expense');
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);

                expect(yield* countRows(deviceB, typed)).toBe(0);
                yield* refreshAndSettle(deviceB, cloud);
                yield* expectOnBoth(deviceB, database => countRows(database, typed), 0);
            })
        );

        it.effect('sends an edit again that reaches a merge while its first upload is in flight', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;

                yield* reapplyAll(deviceB);
                yield* refreshAllBalances(deviceB);

                const sent = yield* onlyRevision(deviceB, null);

                yield* editAmount(testDb, 'tx-expense');
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(yield* entryAmounts(deviceB, 'tx-expense')).toEqual([EDITED_AMOUNT]);
                expect(yield* onlyRevision(deviceB, null)).toBeGreaterThan(sent);
            })
        );

        it.effect('sends an edit that reaches a merge whose own record was uploaded before', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* settledRefund;

                yield* revertAllMerges(testDb);
                yield* refreshAndSettle(deviceB, cloud);
                yield* runSql(deviceB, `UPDATE transactions SET refund_auto_pair_disabled = 0`);
                yield* refreshAndSettle(deviceB, cloud);
                yield* mergeRefundByHand(deviceB);

                const sent = yield* onlyRevision(deviceB, 'rf-expense');

                yield* editAmount(testDb, 'rf-refund-0');
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(yield* entryAmounts(deviceB, 'rf-refund-0')).toEqual([EDITED_AMOUNT]);
                expect(yield* onlyRevision(deviceB, 'rf-expense')).toBeGreaterThan(sent);
            })
        );

        it.effect.each(['accounts', 'categories', 'tags'])('wakes a record on resume that waited for %s', table =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pairOnBoth;
                const tag = yield* new TestSeedService(testDb).tag('Trip');

                yield* new TestSeedService(testDb).transactionTag(yield* idOf(testDb, 'tx-expense'), tag.id);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                const [stored] = yield* queryRows<{ readonly syncZone: string; readonly syncId: string; readonly payload: string }>(
                    deviceB,
                    `SELECT sync_zone AS syncZone, sync_id AS syncId, payload FROM sync_record WHERE sync_id = ?`,
                    [yield* syncIdOf(deviceB, 'tx-expense')]
                );
                const [target] = yield* queryRows<{ readonly syncId: string }>(deviceB, `SELECT sync_id AS syncId FROM ${table} LIMIT 1`);

                yield* runSql(
                    deviceB,
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                    VALUES (?, ?, 'Transaction', ?, ?, 'waiting', ?)`,
                    [stored.syncZone, stored.syncId, table, target.syncId, stored.payload]
                );
                yield* onDevice(
                    deviceB,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );

                expect(yield* countRows(deviceB, 'sync_pending')).toBe(0);
                yield* resetTestDb(deviceB);
            })
        );
    });
});
