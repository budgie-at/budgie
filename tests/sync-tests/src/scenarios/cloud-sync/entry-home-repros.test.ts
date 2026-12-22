import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb, TestSeedService } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { Db, ExternalSourceEnum, PERSONAL_SYNC_ZONE, SyncRecordTypeEnum, TransactionReceiptRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import {
    AMOUNT,
    applyOnDevice,
    bootstrapDevices,
    bootstrapMonoDevices,
    countRows,
    DELIVERIES,
    deliver,
    editAmount,
    editRecord,
    expectNothingPending,
    expectOnBoth,
    fieldsOf,
    firstAccountIdOf,
    idOf,
    mergeDuplicateCaptureOnBoth,
    mergedOnDeviceB,
    mergeRefundByHand,
    mergeRefundOnBoth,
    onDevice,
    onTransactions,
    OPERATED_AT,
    pullBeforePush,
    pullDevice,
    pullOnDeviceB,
    pushDevice,
    pushNewIncomeMergeFromDeviceB,
    queryRows,
    readBalances,
    readLiveTransactions,
    reapplyAll,
    refundAndOtherExpenseOnBoth,
    renameRecord,
    recordNameOf,
    refreshAllBalances,
    refreshAndSettle,
    revertOnDeviceB,
    runSql,
    separateOnDeviceA,
    setComment,
    settleAndExpectNothingLeft,
    settleDevices,
    standalone,
    syncIdOf,
    testDb
} from '../../harness';

import type { DB } from '@budgie/contracts';

const WAITING = 10_000;
const entriesSchema = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)));

const refundsOf = (expenseAmount: number, refundAmounts: readonly number[], refundTitles?: readonly string[]) =>
    bootstrapDevices(seed =>
        Effect.gen(function* () {
            yield* seed.accountPair();
            yield* seed.refundedExpense({
                accountId: yield* firstAccountIdOf(testDb),
                expenseAmount,
                refundAmounts,
                title: 'StoreX',
                ...(refundTitles !== undefined && { refundTitles })
            });
        })
    );

const absorbedRefunds = (database: DB) =>
    queryRows<{ readonly refund: string }>(
        database,
        `SELECT t.external_id AS refund FROM transactions t WHERE t.consolidation_parent_transaction_id IS NOT NULL ORDER BY 1`
    ).pipe(Effect.map(rows => rows.map(({ refund }) => refund)));

const liveOnDeleted = (database: DB) =>
    countRows(database, 'transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id WHERE t.deleted_at IS NOT NULL');

const deleteById = (database: DB, externalId: string) =>
    Effect.gen(function* () {
        const id = yield* idOf(database, externalId);

        yield* onTransactions(
            database,
            Effect.flatMap(TransactionService, service => service.deleteById(id))
        );
    });

describe('cloud-sync/entry home repros', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('repros', it => {
        it.effect.each(DELIVERIES)('keeps a refund merged again by hand after undoing both %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundsOf(50 * AMOUNT, [30 * AMOUNT, 20 * AMOUNT], ['StoreX', 'StoreX']);

                yield* reapplyAll(testDb);
                yield* refreshAndSettle(deviceB, cloud);
                yield* expectOnBoth(deviceB, absorbedRefunds, ['rf-refund-0', 'rf-refund-1']);
                yield* separateOnDeviceA;
                yield* mergeRefundByHand(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullOnDeviceB(deviceB, cloud, delivery);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* expectOnBoth(deviceB, absorbedRefunds, ['rf-refund-0']);
            })
        );

        it.effect.each(DELIVERIES)('keeps the money of a second refund merged on B while A undoes the first %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundsOf(50 * AMOUNT, [30 * AMOUNT, 20 * AMOUNT], ['StoreX', 'Other shop']);

                yield* reapplyAll(testDb);
                yield* refreshAndSettle(deviceB, cloud);
                yield* mergeRefundByHand(deviceB, 'rf-expense', 'rf-refund-1');
                yield* separateOnDeviceA;
                yield* pushDevice(testDb, cloud);
                yield* pullOnDeviceB(deviceB, cloud, delivery);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* expectOnBoth(deviceB, readBalances, []);
            })
        );

        it.effect.each(DELIVERIES)('keeps two devices and a fresh one equal when B merges both refunds after A undid one %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundsOf(100 * AMOUNT, [40 * AMOUNT, 60 * AMOUNT]);

                yield* mergeRefundByHand(testDb);
                yield* separateOnDeviceA;
                yield* reapplyAll(deviceB);
                yield* refreshAllBalances(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                const live = yield* readLiveTransactions(testDb);

                yield* expectOnBoth(deviceB, readBalances, []);
                yield* expectOnBoth(deviceB, readLiveTransactions, live);
                yield* resetTestDb(deviceB);
                yield* pullDevice(deviceB, cloud, 'device-c');
                expect(yield* readBalances(deviceB)).toEqual([]);
                expect(yield* readLiveTransactions(deviceB)).toEqual(live);
            })
        );

        it.effect.each(DELIVERIES)('does not double a separated capture that the user edits %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeDuplicateCaptureOnBoth;

                yield* separateOnDeviceA;
                yield* runSql(testDb, `UPDATE transactions SET comment = 'edited capture' WHERE external_id IS NULL`);
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, readBalances, [-2 * AMOUNT]);
                yield* expectOnBoth(deviceB, readLiveTransactions, [standalone(null), standalone('bank-coffee')]);
            })
        );

        it.effect.each(DELIVERIES)('leaves no live entry on a refund deleted after its separation %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeRefundOnBoth;

                yield* separateOnDeviceA;
                yield* deleteById(testDb, 'rf-refund-0');
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, delivery);
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, liveOnDeleted, 0);
            })
        );

        it.effect('leaves no live entry on a deleted refund that arrives before its unmerged expense', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeRefundOnBoth;

                yield* settleDevices(testDb, deviceB, cloud);
                yield* revertOnDeviceB(deviceB);
                yield* deleteById(deviceB, 'rf-refund-0');
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, { chunkSize: 1, order: 'upload' });
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* expectOnBoth(deviceB, liveOnDeleted, 0);
            })
        );

        it.effect.each(['amount', 'comment'] as const)('does not wake a stale merge after the user edits a source: %s', kind =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* pushNewIncomeMergeFromDeviceB;
                const [batch] = cloud.pull('device-a');
                const income = yield* syncIdOf(deviceB, 'tx-income');

                yield* applyOnDevice(testDb, {
                    ...batch,
                    records: batch.records.filter(record => recordNameOf(record) !== income)
                });
                yield* revertOnDeviceB(deviceB);
                yield* kind === 'amount' ? editAmount(deviceB, 'tx-income', 2 * AMOUNT) : setComment(deviceB, 'tx-income');
                yield* pushDevice(deviceB, cloud);
                yield* pullBeforePush(cloud, { chunkSize: 1, order: 'upload' });
                yield* refreshAndSettle(deviceB, cloud);

                yield* expectOnBoth(deviceB, readBalances, [-AMOUNT, kind === 'amount' ? 2 * AMOUNT : AMOUNT]);
                yield* expectNothingPending(deviceB);
            })
        );

        it.effect.each([
            { name: 'onto the same expense', expense: 'rf-expense' },
            { name: 'onto another expense', expense: 'other-expense' }
        ])('keeps the undo of the peer when B undoes and merges again by hand $name', ({ expense }) =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* refundAndOtherExpenseOnBoth;

                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* separateOnDeviceA;
                yield* pushDevice(testDb, cloud);
                yield* revertOnDeviceB(deviceB);
                yield* mergeRefundByHand(deviceB, expense);
                yield* pullOnDeviceB(deviceB, cloud, {});
                yield* settleDevices(testDb, deviceB, cloud);

                yield* expectOnBoth(deviceB, database => readBalances(database).pipe(Effect.map(balances => balances.length)), 1);
                yield* assertStoredBalancesMatchLedger(testDb);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('keeps stored balances right when a moved refund arrives before its new expense', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapDevices(seed =>
                    Effect.gen(function* () {
                        yield* seed.accountPair();

                        const [{ id: fromId }, { id: toId }] = yield* queryRows<{ readonly id: number }>(
                            testDb,
                            `SELECT id FROM accounts WHERE external_id IN ('mono-from', 'mono-to') ORDER BY external_id`
                        );

                        yield* seed.bankPairExpense(
                            { externalId: 'rf-expense', operatedAt: OPERATED_AT },
                            { accountId: fromId, amount: 50 * AMOUNT }
                        );
                        yield* seed.bankPairIncome(
                            { externalId: 'rf-refund-0', operatedAt: new Date(OPERATED_AT.getTime() + 3_600_000) },
                            { accountId: toId, amount: 50 * AMOUNT }
                        );
                        yield* seed.bankPairExpense(
                            { externalId: 'other-expense', operatedAt: new Date(OPERATED_AT.getTime() - 30 * 86_400_000) },
                            { accountId: fromId, amount: 60 * AMOUNT }
                        );
                    })
                );

                yield* mergeRefundByHand(testDb, 'rf-expense');
                yield* separateOnDeviceA;
                yield* mergeRefundByHand(testDb, 'other-expense');
                yield* pushDevice(testDb, cloud);
                yield* mergeRefundByHand(deviceB, 'rf-expense');
                yield* pullOnDeviceB(deviceB, cloud, { chunkSize: 1, order: 'upload' });
                yield* settleAndExpectNothingLeft(deviceB, cloud);

                yield* assertStoredBalancesMatchLedger(testDb);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('leaves no empty transaction when the outer nested merge meets a duplicate receipt fingerprint', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapMonoDevices;
                const scanOn = (database: DB) =>
                    Effect.gen(function* () {
                        const receipt = yield* new TestSeedService(database).manualExpense({
                            accountId: yield* firstAccountIdOf(database),
                            amount: AMOUNT,
                            operatedAt: OPERATED_AT,
                            title: 'Coffee Shop',
                            externalSource: ExternalSourceEnum.RECEIPT
                        });

                        yield* Effect.flatMap(TransactionReceiptRepository, repository =>
                            repository.insert({
                                transactionId: receipt.id,
                                fingerprint: 'FP-SHARED',
                                receiptNumber: 'R1',
                                merchantVatId: 'VAT',
                                merchantLegalName: 'Cafe LLC'
                            })
                        ).pipe(Effect.provide(TransactionReceiptRepository.layer), Effect.provideService(Db, database));
                    });
                const captureOn = new TestSeedService(deviceB);

                yield* scanOn(testDb);
                yield* captureOn.manualExpense({
                    accountId: yield* firstAccountIdOf(deviceB),
                    amount: AMOUNT,
                    operatedAt: new Date(OPERATED_AT.getTime() + 10_000),
                    title: 'Coffee Shop',
                    externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
                });
                yield* scanOn(deviceB);
                yield* reapplyAll(deviceB);
                yield* captureOn.bankPairExpense(
                    { externalId: 'bank-1', operatedAt: new Date(OPERATED_AT.getTime() + 30_000) },
                    { accountId: yield* firstAccountIdOf(deviceB), amount: AMOUNT }
                );
                yield* reapplyAll(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* refreshAllBalances(testDb);
                yield* pullDevice(testDb, cloud, 'device-a', { order: 'reverse' });

                expect(
                    yield* countRows(
                        testDb,
                        `transactions t WHERE t.deleted_at IS NULL AND t.consolidation_parent_transaction_id IS NULL
                            AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = t.id)`
                    )
                ).toBe(0);
            })
        );

        it.effect(
            'resumes ten thousand waiting merges without too many SQL variables',
            () =>
                Effect.gen(function* () {
                    const { deviceB, rest, merge } = yield* mergedOnDeviceB;
                    const [entry] = yield* Schema.decodeEffect(entriesSchema)(String(fieldsOf(merge)['entries']));

                    yield* resetTestDb(deviceB);
                    yield* deliver(deviceB, rest);
                    yield* runSql(deviceB, 'BEGIN');

                    for (let index = 0; index < WAITING; index += 1) {
                        const entries = yield* Schema.encodeEffect(entriesSchema)([
                            { ...entry, syncId: `waiting-entry-${index}`, originalTransactionSyncId: `missing-${index}` }
                        ]);
                        const payload = yield* renameRecord(editRecord(merge, { entries }), `waiting-${index}`);

                        yield* runSql(
                            deviceB,
                            `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                            VALUES (?, ?, ?, 'transactions', ?, 'waiting', ?)`,
                            [PERSONAL_SYNC_ZONE, `waiting-${index}`, SyncRecordTypeEnum.TRANSACTION, `missing-${index}`, payload]
                        );
                    }

                    yield* runSql(deviceB, 'COMMIT');

                    const result = yield* onDevice(
                        deviceB,
                        Effect.flatMap(SyncApplyService, service => service.resume())
                    );

                    expect(result.heldBack).toBe(WAITING);
                }),
            { timeout: 120_000 }
        );
    });
});
