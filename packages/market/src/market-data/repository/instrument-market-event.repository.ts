import { Db, InstrumentMarketEventEntityTable, InstrumentMarketEventTypeEnum } from '@budgie/contracts';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import type { InstrumentMarketEventCreateEntityInterface, InstrumentMarketEventEntityInterface } from '@budgie/contracts';

export class InstrumentMarketEventRepository extends Context.Service<InstrumentMarketEventRepository>()(
    '@budgie/market/InstrumentMarketEventRepository',
    {
        make: Effect.sync(() => {
            const NO_EVENTS: readonly InstrumentMarketEventEntityInterface[] = [];

            return {
                insertMissing: (inputs: readonly InstrumentMarketEventCreateEntityInterface[]) =>
                    isNotEmptyArray([...inputs])
                        ? Db.query(db =>
                              db
                                  .insert(InstrumentMarketEventEntityTable)
                                  .values([...inputs])
                                  .onConflictDoNothing()
                                  .returning()
                          )
                        : Effect.succeed(NO_EVENTS),
                findSplits: (instrumentIds: readonly number[]) =>
                    Db.query(db =>
                        db
                            .select()
                            .from(InstrumentMarketEventEntityTable)
                            .where(
                                and(
                                    inArray(InstrumentMarketEventEntityTable.instrumentId, [...instrumentIds]),
                                    eq(InstrumentMarketEventEntityTable.type, InstrumentMarketEventTypeEnum.SPLIT),
                                    isNull(InstrumentMarketEventEntityTable.deletedAt)
                                )
                            )
                            .orderBy(asc(InstrumentMarketEventEntityTable.eventDate))
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(InstrumentMarketEventRepository, InstrumentMarketEventRepository.make);
}
