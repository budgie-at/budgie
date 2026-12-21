import { BrokerageService } from '@app/brokerage/service/brokerage.service';
import { makeTestDbLayer } from '@budgie-at/test-kit';
import { AccountTypeEnum, Db, InstrumentTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { AccountArchiveService, LedgerWorkload } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { HttpResponse, http } from 'msw';

import { bootstrapDevices, expectSettled, refreshAndSettle, requireInstrument, TestLayer, testDb } from '../../harness';
import { mockServer } from '../../harness/scenario/mock-server';

import type { DB } from '@budgie/contracts';

const LISTING = { symbol: 'BGTX', name: 'Budgie Example Holdings', exchange: 'E2E Exchange', type: InstrumentTypeEnum.EQUITY } as const;

const seedBuy = Effect.gen(function* () {
    mockServer.use(
        http.get('https://query1.finance.yahoo.com/v8/finance/chart/:symbol', () =>
            HttpResponse.json({ chart: { result: [{ meta: { currency: 'USD' }, indicators: { quote: [{ close: [] }] } }] } })
        )
    );
    const dollar = yield* requireInstrument('USD');
    const brokerageService = yield* BrokerageService;
    const cash = yield* brokerageService.create({
        title: 'Broker',
        type: AccountTypeEnum.STOCKS,
        icon: UserIconNameEnum.ChartLine,
        instrumentId: dollar.id,
        currentBalance: 0,
        includeInNetWorth: true,
        isActive: true
    });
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

describe('cloud-sync/archive-trade-concurrency', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('archives a trade once its cash and security accounts are archived on different devices', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, seeded } = yield* bootstrapDevices(() => seedBuy);
                const cashSyncId = yield* syncIdOf(seeded.cashId);
                const securitySyncId = yield* syncIdOf(seeded.securityId);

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
    });
});
