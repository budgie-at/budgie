import { HistoricalMarketDataDrainerService } from '@app/market-data/service/historical-market-data-drainer.service';
import {
    AccountTypeEnum,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentEntityTable,
    InstrumentMarketDataJobEntityTable,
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
import * as TestClock from 'effect/testing/TestClock';
import { HttpResponse, http } from 'msw';

import { getDefined, isDefined } from '@rnw-community/shared';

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
import { mockServer } from '../../harness/scenario/mock-server';

import type { InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

const drainDelayMs = 500;
const storedDays = ['2026-01-14', '2026-01-15', '2026-01-16'];

const resolveStoredAt = (price: number) => new Date(price === 100 ? '2026-01-20T12:00:00.000Z' : '2026-02-03T12:00:00.000Z');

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

const seedHeldSplit = (storedPrice: number) =>
    Effect.gen(function* () {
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
            storedDays.map(priceDate => ({
                instrumentId: stock.id,
                quoteInstrumentId: dollar.id,
                priceDate,
                price: storedPrice,
                adjustedPrice: storedPrice,
                updatedAt: resolveStoredAt(storedPrice),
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

        return { accountId: account.id, dollarId: dollar.id, stockId: stock.id };
    });

const buildChartResponse = (closes: readonly (number | null)[], events = {}, days = storedDays) =>
    HttpResponse.json({
        chart: {
            result: [
                {
                    meta: { currency: 'USD', regularMarketPrice: 25 },
                    events,
                    timestamp: days.map(day => Date.parse(`${day}T14:30:00.000Z`) / 1000),
                    indicators: { quote: [{ close: closes }], adjclose: [{ adjclose: closes }] }
                }
            ]
        }
    });

const insertRefetch = (
    instrumentId: number,
    quoteInstrumentId: number,
    values: Pick<typeof InstrumentMarketDataJobEntityTable.$inferInsert, 'status' | 'attempts'>,
    toDate = '2026-02-03'
) =>
    testDb.insert(InstrumentMarketDataJobEntityTable).values({
        ...values,
        instrumentId,
        quoteInstrumentId,
        fromDate: '2026-01-14',
        toDate,
        isRefetch: true,
        updatedAt: new Date()
    });

const readPrices = (instrumentId: number) =>
    queryRows(testDb, `SELECT price FROM instrument_daily_market_prices WHERE instrument_id = ${instrumentId} ORDER BY price_date`);

const readLiveAdjustments = (accountId: number) =>
    queryRows(
        testDb,
        `SELECT e.amount FROM transactions t JOIN transaction_entries e ON e.transaction_id = t.id
        WHERE t.type = 'ADJUSTMENT' AND e.account_id = ${accountId} AND t.deleted_at IS NULL AND e.deleted_at IS NULL`
    );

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
            const { accountId } = yield* seedHeldSplit(25);

            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(yield* readLiveAdjustments(accountId)).toEqual([{ amount: convertToMicroUnits(30) }]);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('applies a split held back by a refetch out of attempts once a later drain gets prices again', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const { accountId, dollarId, stockId } = yield* seedHeldSplit(100);
            const chartRequests: string[] = [];

            mockServer.use(
                http.get('https://query1.finance.yahoo.com/v8/finance/chart/:symbol', ({ request }) => {
                    chartRequests.push(request.url);

                    if (chartRequests.length === 1) {
                        return HttpResponse.json({ chart: { result: null } });
                    }

                    return buildChartResponse([25, 25, 25]);
                })
            );
            yield* TestClock.setTime(Date.now());
            yield* insertRefetch(stockId, dollarId, { status: InstrumentMarketDataJobStatusEnum.FAILED, attempts: 3 });

            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(chartRequests).toHaveLength(0);
            expect(yield* readLiveAdjustments(accountId)).toEqual([]);

            yield* TestClock.adjust('1 day');
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);
            yield* advanceScheduledDrain(drainDelayMs);

            expect(chartRequests).toHaveLength(1);
            expect(yield* readLiveAdjustments(accountId)).toEqual([]);

            yield* TestClock.adjust('2 days');
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);
            yield* advanceScheduledDrain(drainDelayMs);

            expect(chartRequests).toHaveLength(2);
            expect(yield* readLiveAdjustments(accountId)).toEqual([{ amount: convertToMicroUnits(30) }]);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect.each([
        { name: 'keeps an existing split adjustment', closes: [25, null, 25], storedCloses: [100, 100, 100] },
        { name: 'keeps an existing split adjustment of the first purchase', closes: [null, null, 25], storedCloses: [100, 100, 100] },
        {
            name: 'keeps an existing split adjustment when only a much higher close returns',
            closes: [null, null, 100],
            storedCloses: [25, 25, 100]
        },
        {
            name: 'keeps an existing split adjustment when the stored close was already adjusted',
            closes: [25, null, 25],
            storedCloses: [100, 25, 25]
        },
        {
            name: 'keeps an existing split adjustment when only an already adjusted close returns',
            closes: [null, null, 25],
            storedCloses: [100, 100, 25]
        },
        { name: 'applies a split', closes: [25, null, 25], storedCloses: null },
        { name: 'applies a split to the first purchase', closes: [null, null, 25], storedCloses: null }
    ])('$name when the refetch misses the close of the purchase day', ({ closes, storedCloses }) =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const { accountId, dollarId, stockId } = yield* seedHeldSplit(isDefined(storedCloses) ? 25 : 100);
            const drain = historicalMarketDataDrainerService
                .scheduleDrain()
                .pipe(Effect.andThen(advanceScheduledDrain(drainDelayMs)), Effect.andThen(advanceScheduledDrain(drainDelayMs)));

            mockServer.use(http.get('https://query1.finance.yahoo.com/v8/finance/chart/:symbol', () => buildChartResponse(closes)));
            yield* TestClock.setTime(Date.now());

            if (isDefined(storedCloses)) {
                yield* drain;
                yield* Effect.forEach(storedCloses, (price, index) =>
                    testDb
                        .update(InstrumentDailyMarketPriceEntityTable)
                        .set({ price, adjustedPrice: price, updatedAt: resolveStoredAt(price) })
                        .where(eq(InstrumentDailyMarketPriceEntityTable.priceDate, storedDays[index]))
                );
            }

            yield* insertRefetch(stockId, dollarId, { status: InstrumentMarketDataJobStatusEnum.PENDING });
            yield* drain;

            expect(yield* queryRows(testDb, 'SELECT status FROM instrument_market_data_jobs WHERE is_refetch = 1')).toEqual([
                { status: InstrumentMarketDataJobStatusEnum.COMPLETED }
            ]);
            expect(yield* readLiveAdjustments(accountId)).toEqual([{ amount: convertToMicroUnits(30) }]);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('applies a later split to a missed close when the refetch ran late and first came back empty', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const { dollarId, stockId } = yield* seedHeldSplit(100);
            const laterSplitTime = Date.parse('2026-03-02T14:30:00.000Z') / 1000;
            const responses: (readonly (number | null)[])[] = [[null, null, null, null]];

            mockServer.use(
                http.get('https://query1.finance.yahoo.com/v8/finance/chart/:symbol', ({ request }) =>
                    buildChartResponse(
                        responses.shift() ?? [null, null, 12.5, 13],
                        Number(new URL(request.url).searchParams.get('period2')) > laterSplitTime
                            ? { splits: { [laterSplitTime]: { date: laterSplitTime, numerator: 2, denominator: 1 } } }
                            : {},
                        [...storedDays, '2026-03-05']
                    )
                )
            );
            yield* TestClock.setTime(Date.now());
            yield* insertRefetch(stockId, dollarId, { status: InstrumentMarketDataJobStatusEnum.PENDING });
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(responses).toHaveLength(0);

            expect(yield* readPrices(stockId)).toEqual([{ price: 12.5 }, { price: 12.5 }, { price: 12.5 }]);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('rescales a missed close when an old refetch is the first to find a split', () =>
        Effect.gen(function* () {
            const historicalMarketDataDrainerService = yield* HistoricalMarketDataDrainerService;
            const { dollarId, stockId } = yield* seedHeldSplit(100);
            const splitTime = Date.parse('2026-01-16T14:30:00.000Z') / 1000;

            yield* testDb.delete(InstrumentMarketEventEntityTable);
            yield* testDb
                .update(InstrumentDailyMarketPriceEntityTable)
                .set({ updatedAt: new Date('2026-01-15T12:00:00.000Z') })
                .where(eq(InstrumentDailyMarketPriceEntityTable.instrumentId, stockId));
            mockServer.use(
                http.get('https://query1.finance.yahoo.com/v8/finance/chart/:symbol', () =>
                    buildChartResponse([null, null, 25], {
                        splits: { [splitTime]: { date: splitTime, numerator: 4, denominator: 1 } }
                    })
                )
            );
            yield* TestClock.setTime(Date.now());
            yield* insertRefetch(stockId, dollarId, { status: InstrumentMarketDataJobStatusEnum.PENDING }, '2026-01-16');
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);
            yield* historicalMarketDataDrainerService.scheduleDrain();
            yield* advanceScheduledDrain(drainDelayMs);

            expect(yield* readPrices(stockId)).toEqual([{ price: 25 }, { price: 25 }, { price: 25 }]);
        }).pipe(Effect.provide(TestClockLayer))
    );
});
