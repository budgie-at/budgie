import { InstrumentMarketDataJobEntityTable, InstrumentMarketDataJobStatusEnum } from '@budgie/contracts';
import { and, eq, gte, isNull, lte, notExists } from 'drizzle-orm';
import { QueryBuilder, alias } from 'drizzle-orm/sqlite-core';

export const buildUnrecoveredFailureCondition = () => {
    const recoveringRefetch = alias(InstrumentMarketDataJobEntityTable, 'recovering_refetch');

    return and(
        eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.FAILED),
        notExists(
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
        )
    );
};
