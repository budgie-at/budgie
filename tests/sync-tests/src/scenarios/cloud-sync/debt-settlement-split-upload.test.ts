import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncUploadService } from '@budgie/cloud-sync';
import {
    AccountDebtTypeEnum,
    AccountTypeEnum,
    CategorySourceEnum,
    Db,
    PERSONAL_SYNC_ZONE,
    PRECISION,
    SyncRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import { TransactionDebtSettlementService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isPositiveNumber } from '@rnw-community/shared';

import {
    bootstrapDevices,
    countRows,
    expectSettled,
    onDevice,
    OPERATED_AT,
    pullWithAutomation,
    pushDevice,
    queryRows,
    settleDevices,
    testDb
} from '../../harness';

import type { FakeCloudTransport } from '../../harness';
import type { DB } from '@budgie/contracts';

const AMOUNT = 10 * PRECISION;
const TARGET_BALANCE = 9_000 * PRECISION;

const onSettlement = <A, E>(database: DB, use: (service: TransactionDebtSettlementService['Service']) => Effect.Effect<A, E, Db>) =>
    Effect.flatMap(TransactionDebtSettlementService, use).pipe(
        Effect.provide(TransactionDebtSettlementService.layer),
        Effect.provideService(Db, database)
    );

const fetchPayments = (database: DB) =>
    queryRows<{ readonly id: number; readonly title: string; readonly category: string | null; readonly events: number }>(
        database,
        `SELECT t.id, t.title, c.title AS category, e.category_source AS source,
            (SELECT COUNT(*) FROM debt_events d WHERE d.transaction_id = t.id AND d.deleted_at IS NULL) AS events
        FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id
        LEFT JOIN categories c ON c.id = e.category_id WHERE t.deleted_at IS NULL AND t.type <> 'ADJUSTMENT' ORDER BY t.title`
    );

const uploadOnly = (cloud: FakeCloudTransport, limit: number) =>
    onDevice(
        testDb,
        Effect.gen(function* () {
            const uploadService = yield* SyncUploadService;
            const { saves } = yield* uploadService.pending(limit, new Set(), [PERSONAL_SYNC_ZONE], null);

            expect(saves).toHaveLength(limit);

            yield* uploadService.acknowledge(
                saves.map(({ syncZone, syncId, syncRevision, records, staleTargets }) => ({
                    syncZone,
                    syncId,
                    syncRevision,
                    sentRecords: records.map(record => ({ record, systemFields: cloud.upload([record])[0] })),
                    deletedTargets: staleTargets
                }))
            );
        })
    );

const attachWithSplitUpload = Effect.fnUntraced(function* (
    paymentCount: number,
    backlogCount: number,
    uploadLimit: number,
    correction: number
) {
    const titles = Array.from({ length: paymentCount }, (_, index) => `Payment ${String(index).padStart(2, '0')}`);
    const { deviceB, cloud, seeded } = yield* bootstrapDevices(seed =>
        Effect.gen(function* () {
            const wallet = yield* seed.account({ title: 'Wallet', type: AccountTypeEnum.CASH });
            const debt = yield* seed.account({
                title: 'Debt',
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.LENT,
                targetBalance: TARGET_BALANCE
            });
            const payments = yield* Effect.forEach(titles, title =>
                seed.manualExpense({
                    accountId: wallet.id,
                    type: TransactionTypeEnum.INCOME,
                    amount: AMOUNT,
                    operatedAt: OPERATED_AT,
                    title
                })
            );

            return { seed, wallet, debt, paymentIds: payments.map(({ id }) => id) };
        })
    );

    cloud.isStrict = true;

    yield* settleDevices(testDb, deviceB, cloud);

    if (isPositiveNumber(correction)) {
        const { id } = yield* seeded.seed.sync({ accountId: seeded.wallet.id });

        yield* Effect.flatMap(SyncRepository, repository =>
            repository.update(id, { reconciledAt: OPERATED_AT, reconciledBalance: paymentCount * AMOUNT + correction })
        ).pipe(Effect.provide(SyncRepository.layer), Effect.provideService(Db, testDb));
    }

    yield* testDb.$client.unsafe('UPDATE transactions SET updated_at = 0');
    yield* testDb.$client.unsafe('DELETE FROM sync_outbox');
    yield* Effect.forEach(Array.from({ length: backlogCount }), (_, index) => seeded.seed.category(`Backlog ${index}`), { discard: true });
    yield* onSettlement(testDb, service => service.attachMany(seeded.paymentIds, seeded.debt.id));
    yield* uploadOnly(cloud, uploadLimit);
    yield* pullWithAutomation(deviceB, cloud, 'device-b');

    return { deviceB, cloud, titles };
});

const detach = Effect.fnUntraced(function* (database: DB, titles: readonly string[]) {
    const payments = (yield* fetchPayments(database)).filter(({ title }) => titles.includes(title));

    expect(payments).toHaveLength(titles.length);

    yield* Effect.forEach(payments, ({ id }) => onSettlement(database, service => service.detach(id)), { discard: true });
});

const expectSameOnBothDevices = Effect.fnUntraced(function* (
    deviceB: DB,
    cloud: FakeCloudTransport,
    titles: readonly string[],
    detachedTitles: readonly string[],
    backlogCount: number,
    correction: number
) {
    const rounds = yield* settleDevices(testDb, deviceB, cloud);
    const attachedCount = titles.length - detachedTitles.length;

    for (const database of [testDb, deviceB]) {
        expect((yield* fetchPayments(database)).map(({ id: _id, ...payment }) => payment)).toStrictEqual(
            titles.map(title =>
                detachedTitles.includes(title)
                    ? { title, category: null, source: CategorySourceEnum.USER, events: 0 }
                    : { title, category: 'Lending', source: CategorySourceEnum.DEBT_SETTLEMENT, events: 1 }
            )
        );
        expect(
            yield* queryRows(database, 'SELECT a.title, b.amount FROM accounts a JOIN account_balances b ON b.account_id = a.id ORDER BY 1')
        ).toStrictEqual([
            { title: 'Debt', amount: TARGET_BALANCE - attachedCount * AMOUNT },
            { title: 'Wallet', amount: titles.length * AMOUNT + correction }
        ]);
        expect(yield* countRows(database, 'debt_events WHERE deleted_at IS NULL')).toBe(attachedCount);
        expect(yield* countRows(database, `categories WHERE title GLOB 'Backlog *'`)).toBe(backlogCount);
        expect(yield* countRows(database, 'sync_pending')).toBe(0);
    }

    yield* expectSettled(deviceB, rounds, 3);
    expect(yield* pushDevice(testDb, cloud)).toBe(0);
    expect(yield* pushDevice(deviceB, cloud)).toBe(0);
});

describe('cloud-sync/debt-settlement-split-upload', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        for (const { paymentCount, backlogCount, uploadLimit, uploadedCount, correction } of [
            { paymentCount: 60, backlogCount: 0, uploadLimit: 100, uploadedCount: 50, correction: 0 },
            { paymentCount: 20, backlogCount: 170, uploadLimit: 200, uploadedCount: 15, correction: 0 },
            { paymentCount: 21, backlogCount: 179, uploadLimit: 200, uploadedCount: 10, correction: AMOUNT }
        ]) {
            const upload = `${uploadLimit} of ${2 * paymentCount + backlogCount} changes were uploaded`;

            it.effect(`keeps payments detached by the sender after ${upload}`, () =>
                Effect.gen(function* () {
                    const { deviceB, cloud, titles } = yield* attachWithSplitUpload(paymentCount, backlogCount, uploadLimit, correction);
                    const uploadedPayments = yield* fetchPayments(deviceB);
                    const detachedTitles = titles.slice(5);

                    yield* detach(testDb, detachedTitles);
                    yield* expectSameOnBothDevices(deviceB, cloud, titles, detachedTitles, backlogCount, correction);
                    expect(uploadedPayments.map(({ events }) => events)).toStrictEqual(
                        titles.map((_, index) => (index < uploadedCount ? 1 : 0))
                    );
                })
            );

            it.effect(`keeps payments detached by the other device after ${upload}`, () =>
                Effect.gen(function* () {
                    const { deviceB, cloud, titles } = yield* attachWithSplitUpload(paymentCount, backlogCount, uploadLimit, correction);
                    const uploadedPayments = yield* fetchPayments(deviceB);
                    const detachedTitles = uploadedPayments
                        .filter(({ events }) => events > 0)
                        .map(({ title }) => title)
                        .slice(-10);

                    yield* detach(deviceB, detachedTitles);
                    yield* expectSameOnBothDevices(deviceB, cloud, titles, detachedTitles, backlogCount, correction);
                    expect(detachedTitles).toStrictEqual(titles.slice(uploadedCount - 10, uploadedCount));
                })
            );
        }
    });
});
