import {
    Db,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentMarketDataJobEntityTable,
    InstrumentMarketDataJobStatusEnum
} from '@budgie/contracts';
import { and, eq, inArray, isNull, max, or } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { buildUnrecoveredFailureCondition } from '../utils/build-unrecovered-failure-condition.util';

export class MarketDataCoverageRepository extends Context.Service<MarketDataCoverageRepository>()(
    '@budgie/market/MarketDataCoverageRepository',
    {
        make: Effect.sync(() => {
            const unrecoveredFailureCondition = buildUnrecoveredFailureCondition();

            return {
                findUncompletedRefetches: (instrumentIds: readonly number[]) =>
                    Db.query(db =>
                        db
                            .select({
                                instrumentId: InstrumentMarketDataJobEntityTable.instrumentId,
                                toDate: InstrumentMarketDataJobEntityTable.toDate
                            })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(
                                and(
                                    inArray(InstrumentMarketDataJobEntityTable.instrumentId, [...instrumentIds]),
                                    eq(InstrumentMarketDataJobEntityTable.isRefetch, true),
                                    or(
                                        inArray(InstrumentMarketDataJobEntityTable.status, [
                                            InstrumentMarketDataJobStatusEnum.PENDING,
                                            InstrumentMarketDataJobStatusEnum.RUNNING
                                        ]),
                                        unrecoveredFailureCondition
                                    ),
                                    isNull(InstrumentMarketDataJobEntityTable.deletedAt)
                                )
                            )
                    ),
                findCoveredUntil: Effect.fn('MarketDataCoverageRepository.findCoveredUntil')(function* (
                    instrumentId: number,
                    quoteInstrumentId: number
                ) {
                    const [[price], [job]] = yield* Effect.all([
                        Db.query(db =>
                            db
                                .select({ day: max(InstrumentDailyMarketPriceEntityTable.priceDate) })
                                .from(InstrumentDailyMarketPriceEntityTable)
                                .where(
                                    and(
                                        eq(InstrumentDailyMarketPriceEntityTable.instrumentId, instrumentId),
                                        eq(InstrumentDailyMarketPriceEntityTable.quoteInstrumentId, quoteInstrumentId),
                                        isNull(InstrumentDailyMarketPriceEntityTable.deletedAt)
                                    )
                                )
                        ),
                        Db.query(db =>
                            db
                                .select({ day: max(InstrumentMarketDataJobEntityTable.toDate) })
                                .from(InstrumentMarketDataJobEntityTable)
                                .where(
                                    and(
                                        eq(InstrumentMarketDataJobEntityTable.instrumentId, instrumentId),
                                        eq(InstrumentMarketDataJobEntityTable.quoteInstrumentId, quoteInstrumentId),
                                        eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.COMPLETED),
                                        isNull(InstrumentMarketDataJobEntityTable.deletedAt)
                                    )
                                )
                        )
                    ]);

                    return [price.day, job.day].filter(isDefined).sort().at(-1) ?? null;
                }),
                findCoveredUntilByPairs: Effect.fn('MarketDataCoverageRepository.findCoveredUntilByPairs')(function* (
                    pairs: readonly { readonly instrumentId: number; readonly quoteInstrumentId: number }[]
                ) {
                    const coveredUntilByKey = new Map<string, string | null>();

                    if (!isNotEmptyArray(pairs)) {
                        return coveredUntilByKey;
                    }

                    const pairChunks = Arr.chunksOf(pairs, 200);
                    const [priceChunks, jobChunks] = yield* Effect.all(
                        [
                            Effect.forEach(pairChunks, chunk =>
                                Db.query(db =>
                                    db
                                        .select({
                                            instrumentId: InstrumentDailyMarketPriceEntityTable.instrumentId,
                                            quoteInstrumentId: InstrumentDailyMarketPriceEntityTable.quoteInstrumentId,
                                            day: max(InstrumentDailyMarketPriceEntityTable.priceDate)
                                        })
                                        .from(InstrumentDailyMarketPriceEntityTable)
                                        .where(
                                            and(
                                                isNull(InstrumentDailyMarketPriceEntityTable.deletedAt),
                                                or(
                                                    ...chunk.map(({ instrumentId, quoteInstrumentId }) =>
                                                        and(
                                                            eq(InstrumentDailyMarketPriceEntityTable.instrumentId, instrumentId),
                                                            eq(InstrumentDailyMarketPriceEntityTable.quoteInstrumentId, quoteInstrumentId)
                                                        )
                                                    )
                                                )
                                            )
                                        )
                                        .groupBy(
                                            InstrumentDailyMarketPriceEntityTable.instrumentId,
                                            InstrumentDailyMarketPriceEntityTable.quoteInstrumentId
                                        )
                                )
                            ),
                            Effect.forEach(pairChunks, chunk =>
                                Db.query(db =>
                                    db
                                        .select({
                                            instrumentId: InstrumentMarketDataJobEntityTable.instrumentId,
                                            quoteInstrumentId: InstrumentMarketDataJobEntityTable.quoteInstrumentId,
                                            day: max(InstrumentMarketDataJobEntityTable.toDate)
                                        })
                                        .from(InstrumentMarketDataJobEntityTable)
                                        .where(
                                            and(
                                                eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.COMPLETED),
                                                isNull(InstrumentMarketDataJobEntityTable.deletedAt),
                                                or(
                                                    ...chunk.map(({ instrumentId, quoteInstrumentId }) =>
                                                        and(
                                                            eq(InstrumentMarketDataJobEntityTable.instrumentId, instrumentId),
                                                            eq(InstrumentMarketDataJobEntityTable.quoteInstrumentId, quoteInstrumentId)
                                                        )
                                                    )
                                                )
                                            )
                                        )
                                        .groupBy(
                                            InstrumentMarketDataJobEntityTable.instrumentId,
                                            InstrumentMarketDataJobEntityTable.quoteInstrumentId
                                        )
                                )
                            )
                        ],
                        { concurrency: 'unbounded' }
                    );

                    const mergeDay = (instrumentId: number, quoteInstrumentId: number, day: string | null) => {
                        if (!isDefined(day)) {
                            return;
                        }

                        const key = `${instrumentId}:${quoteInstrumentId}`;
                        const existing = coveredUntilByKey.get(key);

                        if (!isDefined(existing) || day > existing) {
                            coveredUntilByKey.set(key, day);
                        }
                    };

                    for (const row of priceChunks.flat()) {
                        mergeDay(row.instrumentId, row.quoteInstrumentId, row.day);
                    }

                    for (const row of jobChunks.flat()) {
                        mergeDay(row.instrumentId, row.quoteInstrumentId, row.day);
                    }

                    return coveredUntilByKey;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(MarketDataCoverageRepository, MarketDataCoverageRepository.make);
}
