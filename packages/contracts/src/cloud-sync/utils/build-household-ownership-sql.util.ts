import { sql } from 'drizzle-orm';

import { AccountEntityTable } from '../../account/table/account-entity.table';
import { BudgetEntityTable } from '../../budget/table/budget-entity.table';
import { CURRENT_CLOUD_USER_SQL } from '../constant/current-cloud-user-sql.constant';
import { HOUSEHOLD_SYNC_ZONE } from '../constant/household-sync-zone.constant';
import { PERSONAL_SYNC_ZONE } from '../constant/personal-sync-zone.constant';
import { SyncRecordTypeEnum } from '../enum/sync-record-type.enum';
import { SyncOutboxEntityTable } from '../table/sync-outbox-entity.table';
import { SyncRecordEntityTable } from '../table/sync-record-entity.table';

import type { SQL } from 'drizzle-orm';

export const buildHouseholdOwnershipSql = (recordType: SyncRecordTypeEnum.ACCOUNT | SyncRecordTypeEnum.BUDGET) => {
    const table = recordType === SyncRecordTypeEnum.ACCOUNT ? AccountEntityTable : BudgetEntityTable;

    const hasOwner = (condition: SQL) => sql`EXISTS (
        SELECT 1 FROM ${SyncRecordEntityTable}
        WHERE ${SyncRecordEntityTable.syncZone} = ${HOUSEHOLD_SYNC_ZONE}
          AND ${SyncRecordEntityTable.syncId} = ${table.syncId}
          AND ${SyncRecordEntityTable.recordType} = ${recordType}
          AND json_extract(${SyncRecordEntityTable.payload}, '$.encryptedFields.ownerId') ${condition}
    )`;

    return sql`(${table.syncZone} = ${PERSONAL_SYNC_ZONE} OR (${table.syncZone} = ${HOUSEHOLD_SYNC_ZONE} AND NOT ${hasOwner(sql`<> ${CURRENT_CLOUD_USER_SQL}`)} AND (
    EXISTS (
        SELECT 1 FROM ${SyncRecordEntityTable}
        WHERE ${SyncRecordEntityTable.syncZone} = ${PERSONAL_SYNC_ZONE}
          AND ${SyncRecordEntityTable.syncId} = ${table.syncId}
          AND ${SyncRecordEntityTable.recordType} = ${recordType}
    )
    OR EXISTS (
        SELECT 1 FROM ${SyncOutboxEntityTable}
        WHERE ${SyncOutboxEntityTable.syncZone} = ${PERSONAL_SYNC_ZONE}
          AND ${SyncOutboxEntityTable.syncId} = ${table.syncId}
          AND ${SyncOutboxEntityTable.recordType} = ${recordType}
    )
    OR ${hasOwner(sql`= ${CURRENT_CLOUD_USER_SQL}`)}
)))`;
};
