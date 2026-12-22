import { BrokerageService } from '@app/brokerage/service/brokerage.service';
import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { AccountBalanceRepository, Db, InstrumentTypeEnum, SyncZoneRoleEnum } from '@budgie/contracts';
import { AccountArchiveService, LedgerWorkload, TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import {
    bootstrapDevices,
    expectSettled,
    pullDevice,
    pullWithAutomation,
    pushDevice,
    refreshAndSettle,
    readOutboxRows,
    settleDevices,
    shareAndUpload,
    startHousehold,
    TestLayer,
    testDb,
    uploadDevice
} from '../../harness';
import { createBrokerageWithBalance } from '../../harness/brokerage/create-brokerage-with-balance';

import type { DB } from '@budgie/contracts';

const LISTING = { symbol: 'BGTX', name: 'Budgie Example Holdings', exchange: 'E2E Exchange', type: InstrumentTypeEnum.EQUITY } as const;

const ARCHIVE_LEAD_SECONDS = 5;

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

const shareBoughtSecurity = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
    const { cashId, securityId } = yield* seedBuy;

    yield* uploadDevice(testDb, clouds);
    yield* shareAndUpload(testDb, clouds, securityId);

    return { deviceB, clouds, cashId, securityId };
});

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

const backdateArchive = (database: DB, archivedSyncId: string) =>
    Effect.gen(function* () {
        yield* database.$client.unsafe(`UPDATE accounts SET deleted_at = deleted_at - ? WHERE sync_id = ?`, [
            ARCHIVE_LEAD_SECONDS,
            archivedSyncId
        ]);
        yield* database.$client.unsafe(`UPDATE transaction_entries SET deleted_at = deleted_at - ? WHERE deleted_at IS NOT NULL`, [
            ARCHIVE_LEAD_SECONDS
        ]);
        yield* database.$client.unsafe(`UPDATE transactions SET deleted_at = deleted_at - ? WHERE deleted_at IS NOT NULL`, [
            ARCHIVE_LEAD_SECONDS
        ]);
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

const pushRestoreAfterOtherDeviceArchives = (
    ...[deviceB, cloud, restoredSyncId, archivedSyncId]: Parameters<typeof restoreWhileOtherDeviceArchives>
) => restoreWhileOtherDeviceArchives(deviceB, cloud, restoredSyncId, archivedSyncId).pipe(Effect.andThen(pushDevice(testDb, cloud)));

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

                yield* pushRestoreAfterOtherDeviceArchives(deviceB, cloud, securitySyncId, cashSyncId);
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

                yield* expectLiveTrade(testDb, securitySyncId, [cashSyncId], [cashSyncId]);
                yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [cashSyncId], [cashSyncId]);
            })
        );

        it.effect.each([
            { restored: 'cash', order: 'upload' },
            { restored: 'cash', order: 'reverse' },
            { restored: 'security', order: 'upload' },
            { restored: 'security', order: 'reverse' }
        ] as const)(
            'keeps the live trade legs when the device restoring the $restored account pulls single-record batches before pushing: $order',
            ({ restored, order }) =>
                Effect.gen(function* () {
                    const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;
                    const isCashRestored = restored === 'cash';
                    const restoredSyncId = isCashRestored ? cashSyncId : securitySyncId;
                    const archivedSyncId = isCashRestored ? securitySyncId : cashSyncId;

                    yield* restoreWhileOtherDeviceArchives(deviceB, cloud, restoredSyncId, archivedSyncId);
                    yield* backdateArchive(deviceB, archivedSyncId);
                    yield* pushDevice(deviceB, cloud);
                    yield* pullWithAutomation(testDb, cloud, 'device-a', { order, chunkSize: 1 });

                    const legAccountSyncIds = isCashRestored ? [cashSyncId] : [cashSyncId, securitySyncId];

                    yield* expectLiveTrade(testDb, securitySyncId, [restoredSyncId], legAccountSyncIds);
                    yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [restoredSyncId], legAccountSyncIds);
                })
        );

        it.effect('keeps the cash leg on a third device that pulls a cash restore and a security archive together', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;
                const deviceC = Context.get(yield* Layer.build(makeTestDbLayer(null)), Db);

                yield* resetTestDb(deviceC);
                yield* onArchiveDevice(testDb, cashSyncId, false);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* pullWithAutomation(deviceC, cloud, 'device-c');

                yield* onArchiveDevice(testDb, cashSyncId, true);
                yield* onArchiveDevice(deviceB, securitySyncId, false);
                yield* pushDevice(testDb, cloud);
                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(deviceC, cloud, 'device-c');
                yield* pullWithAutomation(testDb, cloud, 'device-a');

                yield* expectLiveTrade(deviceC, securitySyncId, [cashSyncId], [cashSyncId]);
                yield* expectLiveTrade(testDb, securitySyncId, [cashSyncId], [cashSyncId]);
                yield* pushDevice(deviceC, cloud);

                yield* settleAndExpectLiveTrade(deviceB, cloud, securitySyncId, [cashSyncId], [cashSyncId]);
                yield* pullWithAutomation(deviceC, cloud, 'device-c');
                yield* expectLiveTrade(deviceC, securitySyncId, [cashSyncId], [cashSyncId]);
                yield* assertStoredBalancesMatchLedger(deviceC);
            })
        );

        it.effect.each([{ isCashArchived: false }, { isCashArchived: true }])(
            'never edits the trade leg shared by another household member (cash archived too: $isCashArchived)',
            ({ isCashArchived }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, cashId, securityId } = yield* shareBoughtSecurity;

                    yield* pullWithAutomation(deviceB, clouds.household, 'member');

                    expect(yield* liveTradeEntries(deviceB, yield* syncIdOf(securityId))).toHaveLength(1);
                    expect(yield* readOutboxRows(deviceB)).toEqual([]);

                    yield* onArchiveDevice(testDb, yield* syncIdOf(securityId), false);

                    if (isCashArchived) {
                        yield* onArchiveDevice(testDb, yield* syncIdOf(cashId), false);
                    }

                    yield* uploadDevice(testDb, clouds);
                    yield* pullWithAutomation(deviceB, clouds.household, 'member', { order: 'reverse', chunkSize: 1 });

                    expect(yield* readOutboxRows(deviceB)).toEqual([]);
                    yield* assertStoredBalancesMatchLedger(deviceB);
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
            'keeps the trade archived while another device archive arrives in single-record batches: $order',
            ({ order }) =>
                Effect.gen(function* () {
                    const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                    yield* onArchiveDevice(testDb, securitySyncId, false);
                    yield* onArchiveDevice(testDb, cashSyncId, false);
                    yield* pushDevice(testDb, cloud);
                    yield* pullWithAutomation(deviceB, cloud, 'device-b', { order, chunkSize: 1 });

                    expect(yield* liveTradeEntries(deviceB, securitySyncId)).toEqual([]);
                    yield* assertStoredBalancesMatchLedger(deviceB);

                    const rounds = yield* settleDevices(testDb, deviceB, cloud);

                    yield* expectLiveTrade(testDb, securitySyncId, [], []);
                    yield* expectLiveTrade(deviceB, securitySyncId, [], []);
                    yield* expectSettled(deviceB, rounds, 4);
                })
        );

        it.effect.each([
            { operation: 'edit', quantity: 12_000_000 },
            { operation: 'delete', quantity: 0 }
        ])(
            'leaves no trade leg behind for a new member after both sides are shared and the owner runs $operation',
            ({ operation, quantity }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, cashId, securityId } = yield* shareBoughtSecurity;

                    yield* shareAndUpload(testDb, clouds, cashId);

                    const [{ id }] = yield* testDb.$client.unsafe<{ readonly id: number }>(
                        `SELECT id FROM transactions WHERE type = 'TRANSFER'`
                    );
                    const trade = { quantity: 12, price: 100, fee: 0, operatedAt: new Date('2026-03-02T12:00:00.000Z') };

                    yield* Effect.gen(function* () {
                        if (operation === 'edit') {
                            yield* (yield* BrokerageService).update(id, trade, 'Deposit');
                        } else {
                            yield* (yield* TransactionService).deleteById(id);
                        }
                    }).pipe(Effect.provide(TestLayer));
                    yield* uploadDevice(testDb, clouds);
                    yield* pullWithAutomation(deviceB, clouds.household, 'member');

                    const [{ id: memberAccountId }] = yield* deviceB.$client.unsafe<{ readonly id: number }>(
                        `SELECT id FROM accounts WHERE sync_id = ?`,
                        [yield* syncIdOf(securityId)]
                    );
                    const balances = yield* Effect.flatMap(AccountBalanceRepository, repository =>
                        repository.getLedgerBalances([memberAccountId])
                    ).pipe(Effect.provide(AccountBalanceRepository.layer), Effect.provideService(Db, deviceB));

                    yield* assertStoredBalancesMatchLedger(deviceB);
                    expect(balances.get(memberAccountId) ?? 0).toBe(quantity);
                })
        );

        it.effect('#2430 restores the trade legs when the replayed records follow an apply that was never automated', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, cashSyncId, securitySyncId } = yield* bootstrapTrade;

                yield* pushRestoreAfterOtherDeviceArchives(deviceB, cloud, securitySyncId, cashSyncId);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(yield* liveTradeEntries(deviceB, securitySyncId)).not.toHaveLength(2);

                yield* pullWithAutomation(deviceB, cloud, 'device-b-replay');

                expect(yield* liveTradeEntries(deviceB, securitySyncId)).toHaveLength(2);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );
    });
});
