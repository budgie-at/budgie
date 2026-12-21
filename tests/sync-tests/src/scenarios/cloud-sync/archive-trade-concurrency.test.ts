import { assertStoredBalancesMatchLedger, makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, InstrumentTypeEnum } from '@budgie/contracts';
import { AccountArchiveService, LedgerWorkload } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import {
    bootstrapDevices,
    expectSettled,
    pullWithAutomation,
    pushDevice,
    readOutboxRows,
    refreshAndSettle,
    settleDevices,
    TestLayer,
    testDb
} from '../../harness';
import { createBrokerageWithBalance } from '../../harness/brokerage/create-brokerage-with-balance';

import type { DB } from '@budgie/contracts';

const LISTING = { symbol: 'BGTX', name: 'Budgie Example Holdings', exchange: 'E2E Exchange', type: InstrumentTypeEnum.EQUITY } as const;

const seedBuy = Effect.gen(function* () {
    const { brokerageService, cash } = yield* createBrokerageWithBalance(0);
    const securityId = yield* brokerageService.buy(
        cash.integrationId ?? 0,
        LISTING,
        { quantity: 10, price: 100, fee: 0, operatedAt: new Date('2026-03-02T12:00:00.000Z') },
        'Deposit'
    );

    return { cashId: cash.id, securityId };
}).pipe(Effect.provide(TestLayer));

const onArchiveDevice = (database: DB, accountSyncId: string, isRestore: boolean) =>
    Effect.gen(function* () {
        const [{ id }] = yield* database.$client.unsafe<{ readonly id: number }>(`SELECT id FROM accounts WHERE sync_id = ?`, [
            accountSyncId
        ]);
        const accountArchiveService = yield* AccountArchiveService;

        yield* isRestore ? accountArchiveService.restoreById(id) : accountArchiveService.archiveById(id);
    }).pipe(
        Effect.provide(
            AccountArchiveService.layer.pipe(
                Layer.provide(Layer.succeed(LedgerWorkload, LedgerWorkload.of({ runForeground: effect => effect })))
            )
        ),
        Effect.provideService(Db, database)
    );

const syncIdOf = (accountId: number) =>
    testDb.$client
        .unsafe<{ readonly syncId: string }>(`SELECT sync_id AS syncId FROM accounts WHERE id = ?`, [accountId])
        .pipe(Effect.map(([account]) => account.syncId));

const liveTradeEntries = (database: DB, securitySyncId: string) =>
    database.$client.unsafe<{ readonly accountSyncId: string }>(
        `SELECT a.sync_id AS accountSyncId FROM transaction_entries e
        INNER JOIN accounts a ON a.id = e.account_id
        WHERE e.deleted_at IS NULL AND e.transaction_id IN (
            SELECT security_entry.transaction_id FROM transaction_entries security_entry
            INNER JOIN accounts security ON security.id = security_entry.account_id WHERE security.sync_id = ?
        )`,
        [securitySyncId]
    );

const liveAccountSyncIds = (database: DB) =>
    database.$client
        .unsafe<{ readonly syncId: string }>(`SELECT sync_id AS syncId FROM accounts WHERE deleted_at IS NULL ORDER BY sync_id`)
        .pipe(Effect.map(accounts => accounts.map(({ syncId }) => syncId)));

const expectLiveTrade = (database: DB, securitySyncId: string, accountSyncIds: string[], legAccountSyncIds: string[]) =>
    Effect.gen(function* () {
        expect(yield* liveAccountSyncIds(database)).toEqual(accountSyncIds.toSorted());
        expect((yield* liveTradeEntries(database, securitySyncId)).map(({ accountSyncId }) => accountSyncId).toSorted()).toEqual(
            legAccountSyncIds.toSorted()
        );
    });

const bootstrapTrade = Effect.gen(function* () {
    const { deviceB, cloud, seeded } = yield* bootstrapDevices(() => seedBuy);
    const cashSyncId = yield* syncIdOf(seeded.cashId);
    const securitySyncId = yield* syncIdOf(seeded.securityId);

    return { deviceB, cloud, cashSyncId, securitySyncId };
});

const settleAndExpectLiveTrade = (
    deviceB: DB,
    cloud: Parameters<typeof settleDevices>[2],
    securitySyncId: string,
    accountSyncIds: string[],
    legAccountSyncIds: string[]
) =>
    Effect.gen(function* () {
        const rounds = yield* settleDevices(testDb, deviceB, cloud);

        yield* expectLiveTrade(testDb, securitySyncId, accountSyncIds, legAccountSyncIds);
        yield* expectLiveTrade(deviceB, securitySyncId, accountSyncIds, legAccountSyncIds);
        yield* expectSettled(deviceB, rounds, 4);
    });

const restoreWhileOtherDeviceArchives = (
    deviceB: DB,
    cloud: Parameters<typeof settleDevices>[2],
    restoredSyncId: string,
    archivedSyncId: string
) =>
    Effect.gen(function* () {
        yield* onArchiveDevice(testDb, restoredSyncId, false);
        yield* settleDevices(testDb, deviceB, cloud);

        yield* onArchiveDevice(testDb, restoredSyncId, true);
        yield* onArchiveDevice(deviceB, archivedSyncId, false);
    });

describe('cloud-sync/archive-trade-concurrency', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('archives a trade once its cash and security accounts are archived on different devices', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* onArchiveDevice(testDb, cashSyncId, false);
                yield* onArchiveDevice(deviceB, securitySyncId, false);

                const rounds = yield* refreshAndSettle(deviceB, cloud);

                expect(yield* liveTradeEntries(testDb, securitySyncId)).toEqual([]);
                expect(yield* liveTradeEntries(deviceB, securitySyncId)).toEqual([]);
                yield* expectSettled(deviceB, rounds, 4);

                yield* onArchiveDevice(testDb, securitySyncId, true);

                expect(yield* liveTradeEntries(testDb, securitySyncId)).toHaveLength(2);
            })
        );

        it.effect('keeps both trade legs when a restore on one device meets an archive of the security on another', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* onArchiveDevice(testDb, cashSyncId, false);
                yield* onArchiveDevice(testDb, securitySyncId, false);
                yield* onArchiveDevice(testDb, securitySyncId, true);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* onArchiveDevice(testDb, cashSyncId, true);
                yield* onArchiveDevice(deviceB, securitySyncId, false);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* onArchiveDevice(testDb, securitySyncId, true);
                yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [cashSyncId, securitySyncId], [cashSyncId, securitySyncId]);
            })
        );

        it.effect('keeps both trade legs when a restore of the security meets an archive of the cash account on another device', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* restoreWhileOtherDeviceArchives(deviceB, cloud, securitySyncId, cashSyncId);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* onArchiveDevice(testDb, cashSyncId, true);
                yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [cashSyncId, securitySyncId], [cashSyncId, securitySyncId]);
            })
        );

        it.effect('restores the cash leg when the device archiving the cash account pulls a security restore before pushing', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* restoreWhileOtherDeviceArchives(deviceB, cloud, securitySyncId, cashSyncId);
                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b');

                yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [securitySyncId], [cashSyncId, securitySyncId]);
            })
        );

        it.effect('converges when the device restoring the cash account pulls a security archive before pushing', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* restoreWhileOtherDeviceArchives(deviceB, cloud, cashSyncId, securitySyncId);
                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a');

                yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [cashSyncId], [cashSyncId]);
            })
        );

        it.effect('archives the trade on a device that pulls only the cash archive after archiving the security itself', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* onArchiveDevice(testDb, cashSyncId, false);
                yield* pushDevice(testDb, cloud);
                yield* onArchiveDevice(deviceB, securitySyncId, false);
                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b');

                expect(yield* liveTradeEntries(deviceB, securitySyncId)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect.each([{ order: 'upload' }, { order: 'reverse' }] as const)(
            'keeps the trade archived without a local save while another device archive arrives in single-record batches: $order',
            ({ order }) =>
                Effect.gen(function* () {
                    const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                    yield* onArchiveDevice(testDb, securitySyncId, false);
                    yield* onArchiveDevice(testDb, cashSyncId, false);
                    yield* pushDevice(testDb, cloud);
                    yield* pullWithAutomation(deviceB, cloud, 'device-b', { order, chunkSize: 1 });

                    expect(yield* readOutboxRows(deviceB)).toEqual([]);
                    expect(yield* liveTradeEntries(deviceB, securitySyncId)).toEqual([]);
                    yield* assertStoredBalancesMatchLedger(deviceB);
                })
        );
    });
});
