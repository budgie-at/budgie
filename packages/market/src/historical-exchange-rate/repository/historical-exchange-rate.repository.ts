import { Db, HistoricalExchangeRateEntityTable } from '@budgie/contracts';
import { and, asc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import { buildUpsertSet } from '../../@generic/utils/build-upsert-set.util';
import { bulkUpsert } from '../../@generic/utils/bulk-upsert.util';

import type { HistoricalExchangeRateEntityInterface } from '@budgie/contracts';

export class HistoricalExchangeRateRepository extends Context.Service<HistoricalExchangeRateRepository>()(
    '@budgie/market/HistoricalExchangeRateRepository',
    {
        make: Effect.sync(() => {
            const buildPairCondition = (sourceInstrumentId: number, targetInstrumentId: number) =>
                ({
                    sourceInstrumentId,
                    targetInstrumentId
                }) as const;

            return {
                bulkUpsert: (inputs: HistoricalExchangeRateEntityInterface[]) =>
                    bulkUpsert(
                        HistoricalExchangeRateEntityTable,
                        [
                            HistoricalExchangeRateEntityTable.sourceInstrumentId,
                            HistoricalExchangeRateEntityTable.targetInstrumentId,
                            HistoricalExchangeRateEntityTable.rateDate
                        ],
                        inputs,
                        buildUpsertSet(HistoricalExchangeRateEntityTable, ['rate'], [])
                    ),
                findByRateDates: (rateDates: readonly string[]) =>
                    isNotEmptyArray(rateDates)
                        ? Db.query(db =>
                              db
                                  .select()
                                  .from(HistoricalExchangeRateEntityTable)
                                  .where(inArray(HistoricalExchangeRateEntityTable.rateDate, [...rateDates]))
                          )
                        : Effect.succeed([]),
                findForDateOrBefore: (sourceInstrumentId: number, targetInstrumentId: number, rateDate: string) =>
                    Db.query(db =>
                        db.query.HistoricalExchangeRateEntityTable.findFirst({
                            where: { ...buildPairCondition(sourceInstrumentId, targetInstrumentId), rateDate: { lte: rateDate } },
                            orderBy: { rateDate: 'desc' }
                        })
                    ),
                findGapStartDate: (sourceInstrumentId: number, targetInstrumentId: number, sinceDate: string, maxGapDays: number) =>
                    Db.query(db => {
                        const rates = db
                            .select({
                                rateDate: HistoricalExchangeRateEntityTable.rateDate,
                                nextRateDate: sql<
                                    string | null
                                >`LEAD(${HistoricalExchangeRateEntityTable.rateDate}) OVER (ORDER BY ${HistoricalExchangeRateEntityTable.rateDate})`.as(
                                    'next_rate_date'
                                ),
                                previousRateDate: sql<
                                    string | null
                                >`LAG(${HistoricalExchangeRateEntityTable.rateDate}) OVER (ORDER BY ${HistoricalExchangeRateEntityTable.rateDate})`.as(
                                    'previous_rate_date'
                                )
                            })
                            .from(HistoricalExchangeRateEntityTable)
                            .where(
                                and(
                                    eq(HistoricalExchangeRateEntityTable.sourceInstrumentId, sourceInstrumentId),
                                    eq(HistoricalExchangeRateEntityTable.targetInstrumentId, targetInstrumentId)
                                )
                            )
                            .as('rates');
                        const isLeadingGapSql = sql`${rates.previousRateDate} < ${sinceDate} AND julianday(${rates.rateDate}) - julianday(${sinceDate}) > ${maxGapDays}`;

                        return db
                            .select({
                                rateDate: sql<string>`CASE WHEN ${isLeadingGapSql} THEN date(${sinceDate}, '-1 day') ELSE ${rates.rateDate} END`
                            })
                            .from(rates)
                            .where(
                                and(
                                    gte(rates.rateDate, sinceDate),
                                    or(
                                        isLeadingGapSql,
                                        isNull(rates.nextRateDate),
                                        sql`julianday(${rates.nextRateDate}) - julianday(${rates.rateDate}) > ${maxGapDays}`
                                    )
                                )
                            )
                            .orderBy(asc(rates.rateDate))
                            .limit(1);
                    }).pipe(Effect.map(rows => rows.at(0)?.rateDate ?? null)),
                findInDateRange: (sourceInstrumentId: number, targetInstrumentId: number, fromDate: string, toDate: string) =>
                    Db.query(db =>
                        db.query.HistoricalExchangeRateEntityTable.findMany({
                            where: {
                                ...buildPairCondition(sourceInstrumentId, targetInstrumentId),
                                rateDate: { gte: fromDate, lte: toDate }
                            },
                            orderBy: { rateDate: 'asc' }
                        })
                    ),
                findEarliest: (sourceInstrumentId: number, targetInstrumentId: number) =>
                    Db.query(db =>
                        db.query.HistoricalExchangeRateEntityTable.findFirst({
                            where: buildPairCondition(sourceInstrumentId, targetInstrumentId),
                            orderBy: { rateDate: 'asc' }
                        })
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(HistoricalExchangeRateRepository, HistoricalExchangeRateRepository.make);
}
