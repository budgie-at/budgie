import { sql } from 'drizzle-orm';
import { index } from 'drizzle-orm/sqlite-core';

import { buildSyncLinkIdSql } from './build-sync-link-id-sql.util';

export const syncLinkIdIndex = (tableName: string) => {
    const linkId = sql.raw(buildSyncLinkIdSql('payload'));

    return index(`${tableName}_link_id_idx`)
        .on(linkId)
        .where(sql`${linkId} IS NOT NULL`);
};
