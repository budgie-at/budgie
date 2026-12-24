import { HistoricalMarketDataDrainerService } from '@app/market-data/service/historical-market-data-drainer.service';
import {
    AccountTypeEnum,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentEntityTable,
    InstrumentMarketDataJobStatusEnum,
    InstrumentMarketEventEntityTable,
    InstrumentMarketEventTypeEnum,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    SettingsRepository,
    TransactionEntryEntityTable,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { InstrumentMarketDataJobRepository } from '@budgie/market';
import { afterEach, beforeEach, describe, expect, it, vi } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { getDefined } from '@rnw-community/shared';

import {
    advanceScheduledDrain,
    pauseUserWork,
    queryRows,
    refreshAllBalances,
    TestClockLayer,
    TestSeedService,
    testDb,
    Workload
} from '../../harness';

import type { InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

const drainDelayMs = 500;

const buildMarketDataJob = (): InstrumentMarketDataJobEntityInterface => ({
    attempts: 1,
    completedAt: null,
    createdAt: new Date('2026-06-22T05:17:02.000Z'),
    deletedAt: null,
    fromDate: '2026-06-07',
    id: 42,
    instrumentId: 36,
    isRefetch: false,
    lastError: null,
    lockedAt: new Date('2026-06-22T05:17:02.000Z'),
    priority: 10,
    quoteInstrumentId: 2,
    status: InstrumentMarketDataJobStatusEnum.RUNNING,
    toDate: '2026-06-22',
    updatedAt: new Date('2026-06-22T05:17:02.000Z')
});

const claimNextExecutions = vi.fn();
const markFailedExecutions = vi.fn();

const recordClaimNext = <Job>(job: Job) =>
    Effect.suspend(() => {
        claimNextExecutions();

        return Effect.succeed(job);
    });

describe('market-data/historical-market-data-loader', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        claimNextExecutions.mockClear();
        markFailedExecutions.mockClear();
        vi.stubGlobal('requestIdleCallback', null);
        vi.stubGlobal('cancelIdleCallback', null);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it.effect('waits for active user import work before claiming the next market data job', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const instrumentMarketDataJobRepository = yield* InstrumentMarketDataJobRepository;
            vi.spyOn(instrumentMarketDataJobRepository, 'claimNext').mockImplementation(() => recordClaimNext(undefined));
            const releaseImportWork = yield* pauseUserWork(Effect.void);

            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);
            expect(claimNextExecutions).not.toHaveBeenCalled();

            yield* releaseImportWork();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(claimNextExecutions).toHaveBeenCalledTimes(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('waits for active user import work before marking a market data job failed', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const instrumentMarketDataJobRepository = yield* InstrumentMarketDataJobRepository;
            const instrumentRepository = yield* InstrumentRepository;
            const workload = yield* Workload;
            const importWorkReleases: Array<() => Effect.Effect<void>> = [];

            vi.spyOn(instrumentMarketDataJobRepository, 'claimNext')
                .mockReturnValueOnce(recordClaimNext(buildMarketDataJob()))
                .mockImplementation(() => recordClaimNext(undefined));
            vi.spyOn(instrumentRepository, 'findById').mockImplementation(() =>
                pauseUserWork(Effect.void).pipe(
                    Effect.provideService(Workload, workload),
                    Effect.tap(release => Effect.sync(() => importWorkReleases.push(release))),
                    Effect.as(undefined)
                )
            );
            vi.spyOn(instrumentMarketDataJobRepository, 'markFailed').mockReturnValue(
                Effect.suspend(() => {
                    markFailedExecutions();

                    return Effect.void;
                })
            );

            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);
            expect(markFailedExecutions).not.toHaveBeenCalled();

            const releaseImportWork = getDefined(importWorkReleases[0], () => {
                throw new Error('file import did not start');
            });

            yield* releaseImportWork();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(markFailedExecutions).toHaveBeenCalledTimes(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('runs the one-time crypto valuation step once the queue is empty', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const settingsRepository = yield* SettingsRepository;

            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);

            expect((yield* settingsRepository.getSettings()).cryptoStrictValuationVersion).toBe(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('applies a stored split to a holding when the queue is already empty', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const [dollar] = yield* queryRows<{ readonly id: number }>(testDb, "SELECT id FROM instruments WHERE code = 'USD'");
            const [stock] = yield* testDb
                .insert(InstrumentEntityTable)
                .values({
                    code: 'YAHOO:DRN',
                    name: 'DRN',
                    symbol: 'DRN',
                    type: InstrumentTypeEnum.EQUITY,
                    priceProvider: InstrumentPriceProviderEnum.YAHOO,
                    providerInstrumentId: 'DRN',
                    quoteInstrumentId: dollar.id
                })
                .returning();
            const account = yield* new TestSeedService(testDb).account({
                title: 'DRN',
                instrumentId: stock.id,
                type: AccountTypeEnum.STOCKS
            });
            const trade = yield* new TestSeedService(testDb).manualExpense({
                accountId: account.id,
                amount: convertToMicroUnits(10),
                operatedAt: new Date('2026-01-15T12:00:00.000Z'),
                title: 'Trade',
                type: TransactionTypeEnum.INCOME
            });

            yield* testDb.$client.unsafe('UPDATE settings SET default_instrument_id = ?', [dollar.id]);
            yield* testDb.$client.unsafe(
                "INSERT INTO instrument_market_data_jobs (instrument_id, quote_instrument_id, from_date, to_date, status) VALUES (?, ?, '2026-01-14', date('now'), 'COMPLETED')",
                [stock.id, dollar.id]
            );
            yield* testDb.$client.unsafe("UPDATE accounts SET sync_id = '5b7f2c4e-1d3a-4e8b-9c6f-0a2d4e6f8b1c' WHERE id = ?", [account.id]);
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ baseInstrumentId: dollar.id, baseExchangeRate: 100, baseAmount: convertToMicroUnits(1000) })
                .where(eq(TransactionEntryEntityTable.transactionId, trade.id));
            yield* testDb.insert(InstrumentDailyMarketPriceEntityTable).values(
                ['2026-01-14', '2026-01-15', '2026-01-16'].map(priceDate => ({
                    instrumentId: stock.id,
                    quoteInstrumentId: dollar.id,
                    priceDate,
                    price: 25,
                    adjustedPrice: 25,
                    source: 'test'
                }))
            );
            yield* testDb.insert(InstrumentMarketEventEntityTable).values({
                instrumentId: stock.id,
                type: InstrumentMarketEventTypeEnum.SPLIT,
                eventDate: '2026-02-02',
                value: 4,
                source: 'test'
            });
            yield* refreshAllBalances(testDb);
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(
                yield* queryRows(
                    testDb,
                    `SELECT e.amount FROM transactions t JOIN transaction_entries e ON e.transaction_id = t.id
                    WHERE t.type = 'ADJUSTMENT' AND e.account_id = ${account.id} AND e.deleted_at IS NULL`
                )
            ).toEqual([{ amount: convertToMicroUnits(30) }]);
        }).pipe(Effect.provide(TestClockLayer))
    );
});
