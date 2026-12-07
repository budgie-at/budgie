import { int, real, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';

import { convertEnumToDrizzleEnum } from '../../@generic/utils/convert-enum-to-drizzle-enum.util';
import { withBaseEntityTableColumns } from '../../@generic/utils/with-base-entity-table-columns.util';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { InstrumentMarketEventTypeEnum } from '../enum/instrument-market-event-type.enum';

export const InstrumentMarketEventEntityTable = sqliteTable(
    'instrument_market_events',
    withBaseEntityTableColumns({
        instrumentId: int('instrument_id', { mode: 'number' })
            .notNull()
            .references(() => InstrumentEntityTable.id, { onDelete: 'cascade' }),
        type: text('type', { enum: convertEnumToDrizzleEnum(InstrumentMarketEventTypeEnum) })
            .$type<InstrumentMarketEventTypeEnum>()
            .notNull(),
        eventDate: text('event_date').notNull(),
        value: real('value').notNull(),
        source: text('source').notNull()
    }),
    table => [unique().on(table.instrumentId, table.type, table.eventDate)]
);
