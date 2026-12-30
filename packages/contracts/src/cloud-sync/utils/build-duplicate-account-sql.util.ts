import { inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

import { ExternalSourceEnum } from '../../account/enum/external-source.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { CURRENT_CLOUD_USER_SQL } from '../constant/current-cloud-user-sql.constant';
import { OWN_SYNC_ZONES } from '../constant/own-sync-zones.constant';
import { PERSONAL_SYNC_ZONE } from '../constant/personal-sync-zone.constant';
import { SyncRecordTypeEnum } from '../enum/sync-record-type.enum';

import { buildHouseholdOwnershipSql } from './build-household-ownership-sql.util';
import { buildIsSharedSql } from './build-is-shared-sql.util';

import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

const BANK_ACCOUNT_ID_SOURCES = [
    ExternalSourceEnum.MONOBANK,
    ExternalSourceEnum.PRIVATBANK,
    ExternalSourceEnum.ERSTE,
    ExternalSourceEnum.ENABLE_BANKING
];

const CountedAccountTable = alias(AccountEntityTable, 'counted_account');

const buildOwnerSql = (syncZone: AnySQLiteColumn) =>
    sql`CASE WHEN ${syncZone} IN ${OWN_SYNC_ZONES} THEN ${CURRENT_CLOUD_USER_SQL} ELSE ${syncZone} END`;

const buildMineFirstSql = () => sql`NOT ${buildHouseholdOwnershipSql(SyncRecordTypeEnum.ACCOUNT)}
      AND (${CountedAccountTable.syncZone} = ${PERSONAL_SYNC_ZONE} OR (${CountedAccountTable.syncZone} NOT IN ${OWN_SYNC_ZONES} AND ${CountedAccountTable.syncZone} < ${AccountEntityTable.syncZone}))`;

const buildSameForFamilySql = () =>
    sql`${buildIsSharedSql(CountedAccountTable)} AND ${buildOwnerSql(CountedAccountTable.syncZone)} < ${buildOwnerSql(AccountEntityTable.syncZone)}`;

export const buildDuplicateAccountSql = (isSameForFamily = false) => sql`EXISTS (
    SELECT 1 FROM ${AccountEntityTable} AS ${CountedAccountTable}
    WHERE ${isSameForFamily ? buildSameForFamilySql() : buildMineFirstSql()}
      AND ${CountedAccountTable.deletedAt} IS NULL
      AND ${inArray(CountedAccountTable.externalSource, BANK_ACCOUNT_ID_SOURCES)}
      AND ${CountedAccountTable.externalSource} = ${AccountEntityTable.externalSource}
      AND ${CountedAccountTable.externalId} = ${AccountEntityTable.externalId}
)`;
