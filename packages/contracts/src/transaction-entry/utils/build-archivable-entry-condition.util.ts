import { and, eq, exists, inArray, isNotNull, isNull, ne, notExists, sql } from 'drizzle-orm';
import { QueryBuilder, alias } from 'drizzle-orm/sqlite-core';

import { AccountEntityTable } from '../../account/table/account-entity.table';
import { InstrumentTypeEnum } from '../../instrument/enum/instrument-type.enum';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { TransactionEntryEntityTable } from '../table/transaction-entry-entity.table';

const queryBuilder = new QueryBuilder();

const buildUnprotectedEntryCondition = () => {
    const securityLegEntry = alias(TransactionEntryEntityTable, 'security_leg_entry');

    const hasActiveSecurityLeg = queryBuilder
        .select({ id: securityLegEntry.id })
        .from(securityLegEntry)
        .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, securityLegEntry.accountId))
        .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, AccountEntityTable.instrumentId))
        .where(
            and(
                eq(securityLegEntry.transactionId, TransactionEntryEntityTable.transactionId),
                ne(securityLegEntry.accountId, TransactionEntryEntityTable.accountId),
                isNull(securityLegEntry.deletedAt),
                isNull(AccountEntityTable.deletedAt),
                inArray(InstrumentEntityTable.type, [InstrumentTypeEnum.EQUITY, InstrumentTypeEnum.ETF, InstrumentTypeEnum.FUND])
            )
        );

    return sql`${isNull(TransactionEntryEntityTable.deletedAt)} AND ${notExists(hasActiveSecurityLeg)}`;
};

const buildRetainedEntryOnArchivedAccountCondition = (accountIds: number[]) => {
    const archivingLegEntry = alias(TransactionEntryEntityTable, 'archiving_leg_entry');

    const isOnArchivedAccount = queryBuilder
        .select({ id: AccountEntityTable.id })
        .from(AccountEntityTable)
        .where(and(eq(AccountEntityTable.id, TransactionEntryEntityTable.accountId), isNotNull(AccountEntityTable.deletedAt)));

    const hasArchivingLeg = queryBuilder
        .select({ id: archivingLegEntry.id })
        .from(archivingLegEntry)
        .where(
            and(
                eq(archivingLegEntry.transactionId, TransactionEntryEntityTable.transactionId),
                ne(archivingLegEntry.accountId, TransactionEntryEntityTable.accountId),
                inArray(archivingLegEntry.accountId, accountIds)
            )
        );

    return sql`${isNull(TransactionEntryEntityTable.deletedAt)} AND ${exists(isOnArchivedAccount)} AND ${exists(hasArchivingLeg)}`;
};

export const buildArchivableEntryCondition = (accountIds: number[]) =>
    sql`((${inArray(TransactionEntryEntityTable.accountId, accountIds)} AND ${buildUnprotectedEntryCondition()}) OR (${buildRetainedEntryOnArchivedAccountCondition(accountIds)}))`;
