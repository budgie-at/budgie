import { and, eq, exists, gte, inArray, isNotNull, isNull, ne, notExists, sql } from 'drizzle-orm';
import { QueryBuilder, alias } from 'drizzle-orm/sqlite-core';

import { AccountEntityTable } from '../../account/table/account-entity.table';
import { SECURITY_INSTRUMENT_TYPES } from '../../instrument/constant/security-instrument-types.constant';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { TransactionEntryEntityTable } from '../table/transaction-entry-entity.table';

const queryBuilder = new QueryBuilder();

export const buildLiveSecurityCounterpartQuery = (isLiveLegOnly: boolean) => {
    const securityLegEntry = alias(TransactionEntryEntityTable, 'security_leg_entry');

    return queryBuilder
        .select({ id: securityLegEntry.id })
        .from(securityLegEntry)
        .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, securityLegEntry.accountId))
        .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, AccountEntityTable.instrumentId))
        .where(
            and(
                eq(securityLegEntry.transactionId, TransactionEntryEntityTable.transactionId),
                ne(securityLegEntry.accountId, TransactionEntryEntityTable.accountId),
                ...(isLiveLegOnly ? [isNull(securityLegEntry.deletedAt)] : []),
                isNull(AccountEntityTable.deletedAt),
                inArray(InstrumentEntityTable.type, SECURITY_INSTRUMENT_TYPES)
            )
        );
};

const buildUnprotectedEntryCondition = () =>
    sql`${isNull(TransactionEntryEntityTable.deletedAt)} AND ${notExists(buildLiveSecurityCounterpartQuery(true))}`;

const buildRetainedEntryOnArchivedAccountCondition = (accountIds: number[]) => {
    const sharedLegEntry = alias(TransactionEntryEntityTable, 'shared_leg_entry');

    const isOnArchivedAccount = queryBuilder
        .select({ id: AccountEntityTable.id })
        .from(AccountEntityTable)
        .where(and(eq(AccountEntityTable.id, TransactionEntryEntityTable.accountId), isNotNull(AccountEntityTable.deletedAt)));

    const hasSharedLeg = queryBuilder
        .select({ id: sharedLegEntry.id })
        .from(sharedLegEntry)
        .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, sharedLegEntry.accountId))
        .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, AccountEntityTable.instrumentId))
        .where(
            and(
                eq(sharedLegEntry.transactionId, TransactionEntryEntityTable.transactionId),
                ne(sharedLegEntry.accountId, TransactionEntryEntityTable.accountId),
                inArray(sharedLegEntry.accountId, accountIds),
                inArray(InstrumentEntityTable.type, SECURITY_INSTRUMENT_TYPES)
            )
        );

    return sql`${exists(isOnArchivedAccount)} AND ${exists(hasSharedLeg)}`;
};

export const buildArchivableEntryCondition = (accountIds: number[]) =>
    sql`${buildUnprotectedEntryCondition()} AND (${inArray(TransactionEntryEntityTable.accountId, accountIds)} OR (${buildRetainedEntryOnArchivedAccountCondition(accountIds)}))`;

export const buildRestorableEntryCondition = (accountIds: number[], archivedAt: Date) =>
    sql`${gte(TransactionEntryEntityTable.deletedAt, archivedAt)} AND (${inArray(TransactionEntryEntityTable.accountId, accountIds)} OR (${buildRetainedEntryOnArchivedAccountCondition(accountIds)}))`;

export const buildLiveTradeLegCondition = () => {
    const isOnLiveAccount = queryBuilder
        .select({ id: AccountEntityTable.id })
        .from(AccountEntityTable)
        .where(and(eq(AccountEntityTable.id, TransactionEntryEntityTable.accountId), isNull(AccountEntityTable.deletedAt)));

    return sql`(${exists(isOnLiveAccount)} OR ${exists(buildLiveSecurityCounterpartQuery(false))})`;
};
