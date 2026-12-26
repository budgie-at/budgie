import {
    AccountEntityTable,
    Db,
    ExchangeRateEntityTable,
    InstrumentEntityTable,
    InstrumentTypeEnum,
    getExchangeRateWithHistoricalFallbackSql
} from '@budgie/contracts';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray } from '@rnw-community/shared';

import { buildUpsertSet } from '../../@generic/utils/build-upsert-set.util';
import { bulkUpsert } from '../../@generic/utils/bulk-upsert.util';

import type { ExchangeRateCreateEntityInterface } from '@budgie/contracts';

export class ExchangeRateRepository extends Context.Service<ExchangeRateRepository>()('@budgie/market/ExchangeRateRepository', {
    make: Effect.sync(() => {
        const outerInstrumentId = sql`${AccountEntityTable}.${sql.identifier(AccountEntityTable.instrumentId.name)}`;

        return {
            bulkUpsert: (inputs: ExchangeRateCreateEntityInterface[]) =>
                bulkUpsert(
                    ExchangeRateEntityTable,
                    [ExchangeRateEntityTable.baseInstrumentId, ExchangeRateEntityTable.quoteInstrumentId],
                    inputs,
                    buildUpsertSet(ExchangeRateEntityTable, ['rate', 'source'], [])
                ),
            getLatestUpdatedAt: Db.query(db =>
                db
                    .select({ updatedAt: sql<Date | null>`MAX(${ExchangeRateEntityTable.updatedAt})` })
                    .from(ExchangeRateEntityTable)
                    .where(isNull(ExchangeRateEntityTable.deletedAt))
            ),
            findByBaseAndQuoteIds: (baseInstrumentId: number, quoteInstrumentId: number) =>
                Db.query(db =>
                    db.query.ExchangeRateEntityTable.findFirst({
                        where: { baseInstrumentId, quoteInstrumentId }
                    })
                ),
            findByInstrumentIds: (instrumentIds: readonly number[]) =>
                isEmptyArray(instrumentIds)
                    ? Effect.succeed([])
                    : Db.query(db =>
                          db
                              .select({
                                  baseInstrumentId: ExchangeRateEntityTable.baseInstrumentId,
                                  quoteInstrumentId: ExchangeRateEntityTable.quoteInstrumentId,
                                  rate: ExchangeRateEntityTable.rate
                              })
                              .from(ExchangeRateEntityTable)
                              .where(
                                  and(
                                      inArray(ExchangeRateEntityTable.baseInstrumentId, [...instrumentIds]),
                                      inArray(ExchangeRateEntityTable.quoteInstrumentId, [...instrumentIds])
                                  )
                              )
                      ),
            findAllPairs: Db.query(db =>
                db
                    .select({
                        baseInstrumentId: ExchangeRateEntityTable.baseInstrumentId,
                        quoteInstrumentId: ExchangeRateEntityTable.quoteInstrumentId,
                        rate: ExchangeRateEntityTable.rate,
                        source: ExchangeRateEntityTable.source
                    })
                    .from(ExchangeRateEntityTable)
            ),
            findUnitAccountValuationRates: (quoteInstrumentId: number) =>
                Db.query(db =>
                    db
                        .selectDistinct({
                            instrumentId: AccountEntityTable.instrumentId,
                            rate: sql<number | null>`${getExchangeRateWithHistoricalFallbackSql(quoteInstrumentId, outerInstrumentId)}`
                        })
                        .from(AccountEntityTable)
                        .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, AccountEntityTable.instrumentId))
                        .where(and(ne(InstrumentEntityTable.type, InstrumentTypeEnum.FIAT), isNull(AccountEntityTable.deletedAt)))
                )
        };
    })
}) {
    static readonly layer = Layer.effect(ExchangeRateRepository, ExchangeRateRepository.make);
}
