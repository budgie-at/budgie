import { sql } from 'drizzle-orm';

import { CURRENT_CLOUD_USER_SQL } from '../constant/current-cloud-user-sql.constant';
import { PERSONAL_SYNC_ZONE } from '../constant/personal-sync-zone.constant';
import { SYNC_SHARING_ID } from '../constant/sync-sharing.constant';
import { SyncDocStoreEnum } from '../enum/sync-doc-store.enum';

import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export const buildIsSharedSql = (table: Readonly<Record<'syncZone' | 'syncId' | 'deletedAt', AnySQLiteColumn>>) =>
    sql`(${table.syncZone} <> ${PERSONAL_SYNC_ZONE} OR (${table.deletedAt} IS NULL AND ${table.syncId} IN (
        SELECT share.key FROM sync_record sharing, json_each(sharing.payload) share, sync_record membership
        WHERE sharing.sync_zone = ${SyncDocStoreEnum.OWN}
          AND sharing.sync_id = ${SYNC_SHARING_ID}
          AND membership.sync_zone = ${SyncDocStoreEnum.FAMILY}
          AND membership.sync_id = ${CURRENT_CLOUD_USER_SQL} || '/member'
          AND json_extract(share.value, '$[0].member') = json_extract(membership.payload, '$.member')
    )))`;
