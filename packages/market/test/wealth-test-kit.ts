import { TestSeedService } from '@budgie-at/test-kit';
import {
    AccountBalanceRepository,
    convertToMicroUnits,
    Db,
    InstrumentMarketEventTypeEnum,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTypeEnum
} from '@budgie/contracts';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { formatUtcDay } from '../src/@generic/utils/format-utc-day.util';
import { InstrumentDailyMarketPriceRepository } from '../src/market-data/repository/instrument-daily-market-price.repository';
import { InstrumentMarketEventRepository } from '../src/market-data/repository/instrument-market-event.repository';
import { WealthSeriesService } from '../src/wealth/service/wealth-series.service';

import { requireInstrumentByCode } from './test-context';

import type { WealthSeriesPointInterface } from '../src/wealth/interface/wealth-series-point.interface';

const MS_PER_DAY = 86_400_000;

export const WealthLayer = Layer.mergeAll(
    WealthSeriesService.layer,
    InstrumentDailyMarketPriceRepository.layer,
    InstrumentMarketEventRepository.layer,
    AccountBalanceRepository.layer
);

export const at = (day: string) => new Date(`${day}T12:00:00.000Z`);

export const daysBetween = (fromDay: string, toDay: string) =>
    Array.from({ length: (Date.parse(toDay) - Date.parse(fromDay)) / MS_PER_DAY + 1 }, (_day, index) =>
        formatUtcDay(new Date(Date.parse(fromDay) + index * MS_PER_DAY))
    );

export const setToday = (day: string) => TestClock.setTime(at(day).getTime());

export const pointOn = (points: readonly WealthSeriesPointInterface[], day: string) =>
    Effect.fromNullishOr(points.find(point => point.day === day));

export const seedStock = Effect.fnUntraced(function* (symbol: string, quoteCode: string) {
    const instruments = yield* InstrumentRepository;
    const quote = yield* requireInstrumentByCode(quoteCode);

    return yield* instruments.create({
        code: `YAHOO:${symbol}`,
        name: symbol,
        symbol,
        type: InstrumentTypeEnum.EQUITY,
        priceProvider: InstrumentPriceProviderEnum.YAHOO,
        providerInstrumentId: symbol,
        quoteInstrumentId: quote.id
    });
});

export const seedPrices = (instrumentId: number, quoteInstrumentId: number, days: readonly string[], price: number) =>
    Effect.flatMap(InstrumentDailyMarketPriceRepository, repository =>
        repository.bulkUpsert(
            days.map(priceDate => ({
                instrumentId,
                quoteInstrumentId,
                priceDate,
                price,
                adjustedPrice: price,
                marketCap: null,
                volume: null,
                source: 'test'
            }))
        )
    );

export const seedSplit = (instrumentId: number, eventDate: string, ratio: number) =>
    Effect.flatMap(InstrumentMarketEventRepository, repository =>
        repository.insertMissing([{ instrumentId, type: InstrumentMarketEventTypeEnum.SPLIT, eventDate, value: ratio, source: 'test' }])
    );

export const seedUnits = Effect.fnUntraced(function* (input: {
    readonly accountId: number;
    readonly units: number;
    readonly day: string;
    readonly baseInstrumentId: number;
    readonly baseAmount: number | null;
    readonly isAdjustment?: boolean;
}) {
    const database = yield* Db;
    const transaction = yield* new TestSeedService(database).manualExpense({
        accountId: input.accountId,
        amount: convertToMicroUnits(Math.abs(input.units)),
        operatedAt: at(input.day),
        type: input.units > 0 ? TransactionTypeEnum.INCOME : TransactionTypeEnum.EXPENSE
    });

    if (input.isAdjustment === true) {
        yield* database
            .update(TransactionEntityTable)
            .set({ type: TransactionTypeEnum.ADJUSTMENT })
            .where(eq(TransactionEntityTable.id, transaction.id));
    }

    const [entry] = yield* database
        .update(TransactionEntryEntityTable)
        .set({
            createdAt: yield* DateTime.nowAsDate,
            baseInstrumentId: input.baseInstrumentId,
            baseAmount: isDefined(input.baseAmount) ? convertToMicroUnits(input.baseAmount) : null,
            baseExchangeRate: isDefined(input.baseAmount) ? input.baseAmount / Math.abs(input.units) : null
        })
        .where(eq(TransactionEntryEntityTable.transactionId, transaction.id))
        .returning();

    return yield* Effect.fromNullishOr(entry);
});
