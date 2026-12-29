import { inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

import { ExternalSourceEnum } from '../../account/enum/external-source.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { OWN_SYNC_ZONES } from '../constant/own-sync-zones.constant';
import { PERSONAL_SYNC_ZONE } from '../constant/personal-sync-zone.constant';
import { SyncRecordTypeEnum } from '../enum/sync-record-type.enum';

import { buildHouseholdOwnershipSql } from './build-household-ownership-sql.util';

import type { SQL } from 'drizzle-orm';

const BANK_ACCOUNT_ID_SOURCES = [
    ExternalSourceEnum.MONOBANK,
    ExternalSourceEnum.PRIVATBANK,
    ExternalSourceEnum.ERSTE,
    ExternalSourceEnum.ENABLE_BANKING
];

const CountedAccountTable = alias(AccountEntityTable, 'counted_account');

export const buildDuplicateAccountSql = (
    isCounted: (table: typeof CountedAccountTable) => SQL = () => sql`1`
) => sql`(NOT ${buildHouseholdOwnershipSql(SyncRecordTypeEnum.ACCOUNT)} AND EXISTS (
    SELECT 1 FROM ${AccountEntityTable} AS ${CountedAccountTable}
    WHERE (${CountedAccountTable.syncZone} = ${PERSONAL_SYNC_ZONE} OR (${CountedAccountTable.syncZone} NOT IN ${OWN_SYNC_ZONES} AND ${CountedAccountTable.syncZone} < ${AccountEntityTable.syncZone}))
      AND ${isCounted(CountedAccountTable)}
      AND ${CountedAccountTable.deletedAt} IS NULL
      AND ${inArray(CountedAccountTable.externalSource, BANK_ACCOUNT_ID_SOURCES)}
      AND ${CountedAccountTable.externalSource} = ${AccountEntityTable.externalSource}
      AND ${CountedAccountTable.externalId} = ${AccountEntityTable.externalId}
))`;
