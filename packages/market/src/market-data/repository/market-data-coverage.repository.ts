import {
    Db,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentMarketDataJobEntityTable,
    InstrumentMarketDataJobStatusEnum
} from '@budgie/contracts';
import { and, eq, gte, inArray, isNull, lte, max, notExists, or } from 'drizzle-orm';
import { QueryBuilder, alias } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

export class MarketDataCoverageRepository extends Context.Service<MarketDataCoverageRepository>()(
    '@budgie/market/MarketDataCoverageRepository',
    {
        make: Effect.sync(() => {
            const recoveringRefetch = alias(InstrumentMarketDataJobEntityTable, 'recovering_refetch');
            const isUnrecoveredFailure = notExists(
                new QueryBuilder()
                    .select({ id: recoveringRefetch.id })
                    .from(recoveringRefetch)
                    .where(
                        and(
                            eq(recoveringRefetch.instrumentId, InstrumentMarketDataJobEntityTable.instrumentId),
                            eq(recoveringRefetch.quoteInstrumentId, InstrumentMarketDataJobEntityTable.quoteInstrumentId),
                            eq(recoveringRefetch.isRefetch, true),
                            eq(recoveringRefetch.status, InstrumentMarketDataJobStatusEnum.COMPLETED),
                            lte(recoveringRefetch.fromDate, InstrumentMarketDataJobEntityTable.fromDate),
                            gte(recoveringRefetch.toDate, InstrumentMarketDataJobEntityTable.toDate),
                            gte(recoveringRefetch.completedAt, InstrumentMarketDataJobEntityTable.updatedAt),
                            isNull(recoveringRefetch.deletedAt)
                        )
                    )
            );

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
                                        and(
                                            eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.FAILED),
                                            isUnrecoveredFailure
                                        )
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
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(MarketDataCoverageRepository, MarketDataCoverageRepository.make);
}
