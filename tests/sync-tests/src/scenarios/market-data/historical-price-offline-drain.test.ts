import { NetworkTypeEnum } from '@app/@generic/enum/network-type.enum';
import { NetworkService } from '@app/@generic/service/network.service';
import { Workload } from '@app/@generic/service/workload.service';
import { HistoricalMarketDataDrainerService } from '@app/market-data/service/historical-market-data-drainer.service';
import {
    AccountRepository,
    AccountTypeEnum,
    Db,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionEntryEntityTable,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { SplitAdjustmentService } from '@budgie/ledger';
import { HistoricalMarketDataService, MarketPricedRevaluationService } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import * as TestClock from 'effect/testing/TestClock';

import { TestSeedService, testDb } from '../../harness';

const SYMBOLS = ['FIRST', 'SECOND'];
const NOW = Date.parse('2026-06-30T12:00:00.000Z');
const TRADE_AT = new Date('2026-06-01T12:00:00.000Z');
const SPLIT_AT = Date.parse('2026-06-20T12:00:00.000Z');

const priceDays = Array.from({ length: 30 }, (_day, index) => Math.floor((TRADE_AT.getTime() + index * 86_400_000) / 1000));
const chart = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))({
    chart: {
        result: [
            {
                meta: { currency: 'USD', regularMarketPrice: 100 },
                timestamp: priceDays,
                indicators: { quote: [{ close: priceDays.map(() => 100) }] },
                events: { splits: { split: { date: SPLIT_AT / 1000, numerator: 4, denominator: 1 } } }
            }
        ]
    }
});

const seedHoldings = Effect.gen(function* () {
    const instrumentRepository = yield* InstrumentRepository;
    const seed = new TestSeedService(testDb);
    const dollar = yield* Effect.flatMap(instrumentRepository.findByCode('USD'), Effect.fromNullishOr);

    yield* testDb.$client.unsafe('UPDATE settings SET default_instrument_id = ?, crypto_strict_valuation_version = 0', [dollar.id]);
    yield* Effect.forEach(SYMBOLS, symbol =>
        Effect.gen(function* () {
            const stock = yield* instrumentRepository.create({
                code: `YAHOO:${symbol}`,
                name: symbol,
                symbol,
                type: InstrumentTypeEnum.EQUITY,
                priceProvider: InstrumentPriceProviderEnum.YAHOO,
                providerInstrumentId: symbol,
                quoteInstrumentId: dollar.id
            });
            const account = yield* seed.account({ title: symbol, instrumentId: stock.id, type: AccountTypeEnum.STOCKS });
            const trade = yield* seed.manualExpense({
                accountId: account.id,
                amount: convertToMicroUnits(10),
                operatedAt: TRADE_AT,
                title: 'Trade',
                type: TransactionTypeEnum.INCOME
            });
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ baseInstrumentId: dollar.id, baseExchangeRate: 400, baseAmount: convertToMicroUnits(4000) })
                .where(eq(TransactionEntryEntityTable.transactionId, trade.id));
            yield* testDb.$client.unsafe('UPDATE transactions SET created_at = ?, updated_at = ? WHERE id = ?', [
                TRADE_AT.getTime() / 1000,
                TRADE_AT.getTime() / 1000,
                trade.id
            ]);
            yield* testDb.$client.unsafe(
                'INSERT INTO account_balances (account_id, amount) VALUES (?, ?) ON CONFLICT (account_id) DO UPDATE SET amount = excluded.amount',
                [account.id, convertToMicroUnits(10)]
            );
        })
    );
});

const readShares = testDb.$client
    .unsafe<{ readonly amount: number }>(
        "SELECT b.amount AS amount FROM account_balances b JOIN accounts a ON a.id = b.account_id WHERE a.title IN ('FIRST', 'SECOND') ORDER BY b.amount"
    )
    .pipe(Effect.map(rows => rows.map(row => row.amount)));

const readStoredState = Effect.all({
    attempts: testDb.$client
        .unsafe<{ readonly attempts: number }>(
            "SELECT j.attempts AS attempts FROM instrument_market_data_jobs j JOIN instruments i ON i.id = j.instrument_id WHERE i.code LIKE 'YAHOO:%' ORDER BY j.attempts"
        )
        .pipe(Effect.map(rows => rows.map(row => row.attempts))),
    shares: readShares,
    valuationVersion: testDb.$client
        .unsafe<{ readonly version: number }>('SELECT crypto_strict_valuation_version AS version FROM settings')
        .pipe(Effect.map(([row]) => row.version))
});

describe('historical price drain offline', () => {
    it.effect('applies the splits of received quotes before the connection returns', () =>
        Effect.gen(function* () {
            const networkType = yield* SubscriptionRef.make(NetworkTypeEnum.WIFI);
            let requests = 0;
            const client = Layer.succeed(
                HttpClient.HttpClient,
                HttpClient.make((request, url) =>
                    Effect.gen(function* () {
                        requests += 1;

                        if (requests === 2) {
                            yield* SubscriptionRef.set(networkType, NetworkTypeEnum.OFFLINE);
                        }

                        if ((yield* SubscriptionRef.get(networkType)) === NetworkTypeEnum.OFFLINE) {
                            return yield* new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request }) });
                        }

                        return HttpClientResponse.fromWeb(
                            request,
                            new Response(chart, { status: url.hostname === 'query1.finance.yahoo.com' ? 200 : 404 })
                        );
                    })
                )
            );
            const layer = Layer.effect(HistoricalMarketDataDrainerService, HistoricalMarketDataDrainerService.make).pipe(
                Layer.provideMerge(
                    Layer.mergeAll(
                        AccountRepository.layer,
                        InstrumentRepository.layer,
                        HistoricalMarketDataService.layer,
                        MarketPricedRevaluationService.layer,
                        SplitAdjustmentService.layer,
                        Layer.mock(NetworkService)({
                            current: SubscriptionRef.get(networkType),
                            changes: SubscriptionRef.changes(networkType)
                        })
                    )
                ),
                Layer.provideMerge(Workload.layer),
                Layer.provideMerge(Layer.mergeAll(Layer.succeed(Db, testDb), client))
            );

            yield* Effect.gen(function* () {
                const drainer = yield* HistoricalMarketDataDrainerService;

                yield* TestClock.setTime(NOW);
                yield* seedHoldings;
                yield* drainer.enqueueActiveAccounts();
                yield* TestClock.adjust('1 minute');

                expect(yield* readStoredState).toEqual({
                    attempts: [1, 1],
                    shares: [convertToMicroUnits(10), convertToMicroUnits(40)],
                    valuationVersion: 0
                });

                yield* SubscriptionRef.set(networkType, NetworkTypeEnum.WIFI);
                yield* TestClock.adjust('1 minute');

                expect(yield* readStoredState).toEqual({
                    attempts: [1, 2],
                    shares: [convertToMicroUnits(40), convertToMicroUnits(40)],
                    valuationVersion: 1
                });
            }).pipe(Effect.provide(layer));
        })
    );
});
