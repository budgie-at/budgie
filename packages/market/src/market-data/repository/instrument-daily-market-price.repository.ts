import { Db, InstrumentDailyMarketPriceEntityTable } from '@budgie/contracts';
import { and, count, desc, eq, getTableColumns, inArray, isNull, lt, lte, max, min, or, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { buildUpsertSet } from '../../@generic/utils/build-upsert-set.util';
import { bulkUpsert } from '../../@generic/utils/bulk-upsert.util';

import type { InstrumentDailyMarketPriceCreateEntityInterface, InstrumentDailyMarketPriceEntityInterface } from '@budgie/contracts';

export class InstrumentDailyMarketPriceRepository extends Context.Service<InstrumentDailyMarketPriceRepository>()(
    '@budgie/market/InstrumentDailyMarketPriceRepository',
    {
        make: Effect.sync(() => {
            const buildInstrumentQuoteCondition = (instrumentId: number, quoteInstrumentId: number) =>
                and(
                    eq(InstrumentDailyMarketPriceEntityTable.instrumentId, instrumentId),
                    eq(InstrumentDailyMarketPriceEntityTable.quoteInstrumentId, quoteInstrumentId),
                    isNull(InstrumentDailyMarketPriceEntityTable.deletedAt)
                );

            const buildInstrumentQuoteFilter = (instrumentId: number, quoteInstrumentId: number) =>
                ({
                    instrumentId,
                    quoteInstrumentId,
                    deletedAt: { isNull: true }
                }) as const;

            return {
                bulkUpsert: (inputs: InstrumentDailyMarketPriceCreateEntityInterface[]) =>
                    bulkUpsert(
                        InstrumentDailyMarketPriceEntityTable,
                        [
                            InstrumentDailyMarketPriceEntityTable.instrumentId,
                            InstrumentDailyMarketPriceEntityTable.quoteInstrumentId,
                            InstrumentDailyMarketPriceEntityTable.priceDate
                        ],
                        inputs,
                        buildUpsertSet(InstrumentDailyMarketPriceEntityTable, ['price', 'marketCap', 'volume', 'source'], ['adjustedPrice'])
                    ),
                insertMissing: (inputs: InstrumentDailyMarketPriceCreateEntityInterface[]) =>
                    isNotEmptyArray(inputs)
                        ? Db.query(db => db.insert(InstrumentDailyMarketPriceEntityTable).values(inputs).onConflictDoNothing()).pipe(
                              Effect.asVoid
                          )
                        : Effect.void,
                findLatest: (instrumentId: number, quoteInstrumentId: number) =>
                    Db.query(db =>
                        db.query.InstrumentDailyMarketPriceEntityTable.findFirst({
                            where: buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId),
                            orderBy: { priceDate: 'desc' }
                        })
                    ),
                findEarliest: (instrumentId: number, quoteInstrumentId: number) =>
                    Db.query(db =>
                        db.query.InstrumentDailyMarketPriceEntityTable.findFirst({
                            where: buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId),
                            orderBy: { priceDate: 'asc' }
                        })
                    ),
                findMissingAdjustedPriceRange: (instrumentId: number, quoteInstrumentId: number) =>
                    Db.query(db =>
                        db
                            .select({
                                fromDate: min(InstrumentDailyMarketPriceEntityTable.priceDate),
                                toDate: max(InstrumentDailyMarketPriceEntityTable.priceDate)
                            })
                            .from(InstrumentDailyMarketPriceEntityTable)
                            .where(
                                and(
                                    buildInstrumentQuoteCondition(instrumentId, quoteInstrumentId),
                                    isNull(InstrumentDailyMarketPriceEntityTable.adjustedPrice)
                                )
                            )
                    ).pipe(Effect.map(([row]) => row)),
                findEarliestPriceDate: (instrumentId: number) =>
                    Db.query(db =>
                        db
                            .select({ priceDate: min(InstrumentDailyMarketPriceEntityTable.priceDate) })
                            .from(InstrumentDailyMarketPriceEntityTable)
                            .where(
                                and(
                                    eq(InstrumentDailyMarketPriceEntityTable.instrumentId, instrumentId),
                                    isNull(InstrumentDailyMarketPriceEntityTable.deletedAt)
                                )
                            )
                    ).pipe(Effect.map(([row]) => row.priceDate)),
                findForDateOrBefore: (instrumentId: number, quoteInstrumentId: number, priceDate: string) =>
                    Db.query(db =>
                        db.query.InstrumentDailyMarketPriceEntityTable.findFirst({
                            where: { ...buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId), priceDate: { lte: priceDate } },
                            orderBy: { priceDate: 'desc' }
                        })
                    ),
                findForDateOrAfter: (instrumentId: number, quoteInstrumentId: number, priceDate: string) =>
                    Db.query(db =>
                        db.query.InstrumentDailyMarketPriceEntityTable.findFirst({
                            where: { ...buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId), priceDate: { gte: priceDate } },
                            orderBy: { priceDate: 'asc' }
                        })
                    ),
                findInDateRange: (instrumentId: number, quoteInstrumentId: number, fromDate: string, toDate: string) =>
                    Db.query(db =>
                        db.query.InstrumentDailyMarketPriceEntityTable.findMany({
                            where: {
                                ...buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId),
                                priceDate: { gte: fromDate, lte: toDate }
                            },
                            orderBy: { priceDate: 'asc' }
                        })
                    ),
                findInDateRangeByInstrumentIds: (
                    instrumentIds: readonly number[],
                    quoteInstrumentIds: readonly number[],
                    fromDate: string,
                    toDate: string
                ) => {
                    if (isEmptyArray(instrumentIds) || isEmptyArray(quoteInstrumentIds)) {
                        return Effect.succeed([]);
                    }

                    const instrumentPlaceholders = instrumentIds.map(() => '?').join(', ');
                    const quotePlaceholders = quoteInstrumentIds.map(() => '?').join(', ');

                    return Db.unsafeRead<{
                        readonly instrumentId: number;
                        readonly quoteInstrumentId: number;
                        readonly priceDate: string;
                        readonly price: number;
                    }>(
                        `SELECT instrument_id AS instrumentId, quote_instrument_id AS quoteInstrumentId, price_date AS priceDate, price FROM instrument_daily_market_prices WHERE instrument_id IN (${instrumentPlaceholders}) AND quote_instrument_id IN (${quotePlaceholders}) AND deleted_at IS NULL AND price_date >= ? AND price_date <= ? ORDER BY instrument_id ASC, quote_instrument_id ASC, price_date ASC`,
                        [...instrumentIds, ...quoteInstrumentIds, fromDate, toDate]
                    );
                },
                findLatestBeforeByInstrumentIds: (
                    instrumentIds: readonly number[],
                    quoteInstrumentIds: readonly number[],
                    beforeDate: string
                ) =>
                    isEmptyArray(instrumentIds) || isEmptyArray(quoteInstrumentIds)
                        ? Effect.succeed([])
                        : Db.query(db =>
                              db
                                  .select({
                                      instrumentId: InstrumentDailyMarketPriceEntityTable.instrumentId,
                                      quoteInstrumentId: InstrumentDailyMarketPriceEntityTable.quoteInstrumentId,
                                      priceDate: sql<string>`MAX(${InstrumentDailyMarketPriceEntityTable.priceDate})`,
                                      price: InstrumentDailyMarketPriceEntityTable.price
                                  })
                                  .from(InstrumentDailyMarketPriceEntityTable)
                                  .where(
                                      and(
                                          inArray(InstrumentDailyMarketPriceEntityTable.instrumentId, [...instrumentIds]),
                                          inArray(InstrumentDailyMarketPriceEntityTable.quoteInstrumentId, [...quoteInstrumentIds]),
                                          isNull(InstrumentDailyMarketPriceEntityTable.deletedAt),
                                          lt(InstrumentDailyMarketPriceEntityTable.priceDate, beforeDate)
                                      )
                                  )
                                  .groupBy(
                                      InstrumentDailyMarketPriceEntityTable.instrumentId,
                                      InstrumentDailyMarketPriceEntityTable.quoteInstrumentId
                                  )
                          ),
                findRecent: (instrumentId: number, quoteInstrumentId: number, limit: number) =>
                    Db.query(db =>
                        db.query.InstrumentDailyMarketPriceEntityTable.findMany({
                            where: buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId),
                            orderBy: { priceDate: 'desc' },
                            limit
                        })
                    ),
                findRecentByPairs: Effect.fn('InstrumentDailyMarketPriceRepository.findRecentByPairs')(function* (
                    pairs: ReadonlyArray<readonly [number, number]>,
                    limit: number
                ) {
                    if (isEmptyArray(pairs) || !isPositiveNumber(limit)) {
                        return new Map<string, InstrumentDailyMarketPriceEntityInterface[]>();
                    }

                    const uniquePairs = [
                        ...new Map(
                            pairs.map(([instrumentId, quoteInstrumentId]) => [
                                `${instrumentId}:${quoteInstrumentId}`,
                                [instrumentId, quoteInstrumentId] as const
                            ])
                        ).values()
                    ];
                    const chunkRows = yield* Effect.forEach(Arr.chunksOf(uniquePairs, 200), chunk =>
                        Db.query(db => {
                            const ranked = db
                                .select({
                                    ...getTableColumns(InstrumentDailyMarketPriceEntityTable),
                                    rowNumber:
                                        sql<number>`ROW_NUMBER() OVER (PARTITION BY ${InstrumentDailyMarketPriceEntityTable.instrumentId}, ${InstrumentDailyMarketPriceEntityTable.quoteInstrumentId} ORDER BY ${InstrumentDailyMarketPriceEntityTable.priceDate} DESC)`.as(
                                            'row_number'
                                        )
                                })
                                .from(InstrumentDailyMarketPriceEntityTable)
                                .where(
                                    and(
                                        isNull(InstrumentDailyMarketPriceEntityTable.deletedAt),
                                        or(
                                            ...chunk.map(([instrumentId, quoteInstrumentId]) =>
                                                and(
                                                    eq(InstrumentDailyMarketPriceEntityTable.instrumentId, instrumentId),
                                                    eq(InstrumentDailyMarketPriceEntityTable.quoteInstrumentId, quoteInstrumentId)
                                                )
                                            )
                                        )
                                    )
                                )
                                .as('ranked');

                            return db
                                .select({
                                    id: ranked.id,
                                    createdAt: ranked.createdAt,
                                    updatedAt: ranked.updatedAt,
                                    deletedAt: ranked.deletedAt,
                                    instrumentId: ranked.instrumentId,
                                    quoteInstrumentId: ranked.quoteInstrumentId,
                                    priceDate: ranked.priceDate,
                                    price: ranked.price,
                                    adjustedPrice: ranked.adjustedPrice,
                                    marketCap: ranked.marketCap,
                                    volume: ranked.volume,
                                    source: ranked.source
                                })
                                .from(ranked)
                                .where(lte(ranked.rowNumber, limit))
                                .orderBy(desc(ranked.priceDate));
                        })
                    );

                    const byPair = new Map<string, InstrumentDailyMarketPriceEntityInterface[]>();

                    for (const row of chunkRows.flat()) {
                        const key = `${row.instrumentId}:${row.quoteInstrumentId}`;
                        const existing = byPair.get(key) ?? [];

                        existing.push(row);
                        byPair.set(key, existing);
                    }

                    return byPair;
                }),
                countByInstrumentAndQuote: (instrumentId: number, quoteInstrumentId: number) =>
                    Db.query(db =>
                        db
                            .select({ count: count() })
                            .from(InstrumentDailyMarketPriceEntityTable)
                            .where(buildInstrumentQuoteCondition(instrumentId, quoteInstrumentId))
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(InstrumentDailyMarketPriceRepository, InstrumentDailyMarketPriceRepository.make);
}
