import { SyncEntityTable, SyncModeEnum } from '@budgie/contracts';
import { BinanceSyncService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as FiberSet from 'effect/FiberSet';
import { http } from 'msw';

import {
    binanceStub,
    buildBinance,
    fetchBinanceTransactions,
    resyncBinance,
    seedCryptoInstrument,
    setupAdaUsdtFixture,
    takeZoneWithoutPayments,
    testDb,
    TestLayer
} from '../../harness';
import { mockServer } from '../../harness/scenario/mock-server';

import type { Services } from '../../harness/scenario/test-runtime';

const RECURRING_SYNC_AGE_MS = 5 * 60 * 1000;
const RESUME_TRADE_ID = 42;

const runAdaUsdtSyncWithCursor = Effect.fnUntraced(function* (mode: SyncModeEnum) {
    const binanceSyncService = yield* BinanceSyncService;

    yield* seedCryptoInstrument('ADA');
    const { sync } = yield* setupAdaUsdtFixture(mode, new Date(Date.now() - RECURRING_SYNC_AGE_MS), `{"ADAUSDT":${RESUME_TRADE_ID}}`);
    const requestedUrls: URL[] = [];

    binanceStub.myTrades({}, new Set<string>(), requestedUrls);
    yield* binanceSyncService.sync();

    return { syncId: sync.id, requestedUrls };
});

describe('binance/trade-cursor-resume', () => {
    it.effect('resumes recurring myTrades requests from the persisted per-symbol fromId cursor', () =>
        Effect.gen(function* () {
            const { syncId, requestedUrls } = yield* runAdaUsdtSyncWithCursor(SyncModeEnum.FORWARD);

            expect(requestedUrls.length).toBeGreaterThan(0);
            expect(requestedUrls[0].searchParams.get('fromId')).toBe(String(RESUME_TRADE_ID + 1));
            expect(requestedUrls[0].searchParams.has('startTime')).toBe(false);
            expect((yield* testDb.select().from(SyncEntityTable).where(eq(SyncEntityTable.id, syncId)))[0]?.binanceTradeCursor).toBe(
                `{"ADAUSDT":${RESUME_TRADE_ID}}`
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores the persisted cursor on a backward run so older trades are still fetched', () =>
        Effect.gen(function* () {
            const { requestedUrls } = yield* runAdaUsdtSyncWithCursor(SyncModeEnum.BACKWARD);

            expect(requestedUrls.length).toBeGreaterThan(0);
            expect(requestedUrls[0].searchParams.has('fromId')).toBe(false);
            expect(requestedUrls[0].searchParams.has('startTime')).toBe(true);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('imports a trade again that a switch of the sync removed while a request was on its way', () =>
        Effect.gen(function* () {
            const binanceSyncService = yield* BinanceSyncService;
            const runPromise = yield* FiberSet.makeRuntimePromise<Services>();

            yield* seedCryptoInstrument('ADA');

            const { sync } = yield* setupAdaUsdtFixture(SyncModeEnum.FORWARD, new Date(Date.now() - RECURRING_SYNC_AGE_MS));

            binanceStub.myTrades({ ADAUSDT: [buildBinance.fill('ADAUSDT', RESUME_TRADE_ID)] });
            yield* binanceSyncService.sync();

            const imported = (yield* fetchBinanceTransactions).map(({ externalId }) => externalId);

            expect(imported).toHaveLength(1);
            mockServer.use(
                http.get(
                    '*/api/v3/myTrades',
                    async () => {
                        await runPromise(takeZoneWithoutPayments);
                    },
                    { once: true }
                )
            );
            yield* resyncBinance(sync.id);
            expect(yield* fetchBinanceTransactions).toHaveLength(0);
            yield* binanceSyncService.sync();
            expect((yield* fetchBinanceTransactions).map(({ externalId }) => externalId)).toEqual(imported);
        }).pipe(Effect.provide(TestLayer))
    );
});
