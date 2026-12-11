import { sql } from 'drizzle-orm';
import { index, int, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { CURRENT_TIMESTAMP } from '../../@generic/constant/current-timestamp.constant';
import { convertEnumToDrizzleEnum } from '../../@generic/utils/convert-enum-to-drizzle-enum.util';
import { withBaseEntityTableColumns } from '../../@generic/utils/with-base-entity-table-columns.util';
import { ExternalSourceEnum } from '../../account/enum/external-source.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { syncIdentityUniqueIndex } from '../../cloud-sync/utils/sync-identity-unique-index.util';
import { withSyncIdentityColumns } from '../../cloud-sync/utils/with-sync-identity-columns.util';
import { TransactionConsolidationTypeEnum } from '../enum/transaction-consolidation-type.enum';
import { TransactionTypeEnum } from '../enum/transaction-type.enum';
import { TransactionUpdatedByEnum } from '../enum/transaction-updated-by.enum';
import { YieldKindEnum } from '../enum/yield-kind.enum';

import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export const TransactionEntityTable = sqliteTable(
    'transactions',
    withBaseEntityTableColumns({
        ...withSyncIdentityColumns(),
        type: text('type', { enum: convertEnumToDrizzleEnum(TransactionTypeEnum) })
            .$type<TransactionTypeEnum>()
            .notNull(),
        title: text('title').notNull(),
        externalId: text('external_id'),
        operatedAt: int('operated_at', { mode: 'timestamp' }).notNull().default(CURRENT_TIMESTAMP),
        comment: text('comment').default('').notNull(),
        toAccountId: int('to_account_id', { mode: 'number' }).references(() => AccountEntityTable.id, { onDelete: 'cascade' }),
        fromAccountId: int('from_account_id', { mode: 'number' }).references(() => AccountEntityTable.id, { onDelete: 'cascade' }),
        exchangeRate: real('exchange_rate').notNull(),
        externalSource: text('external_source', { enum: convertEnumToDrizzleEnum(ExternalSourceEnum) }).$type<ExternalSourceEnum>(),
        updatedBy: text('updated_by', { enum: convertEnumToDrizzleEnum(TransactionUpdatedByEnum) }).$type<TransactionUpdatedByEnum>(),
        needsEmbedding: int('needs_embedding', { mode: 'boolean' }).notNull().default(false),
        importFingerprint: text('import_fingerprint'),
        consolidationParentTransactionId: int('consolidation_parent_transaction_id', { mode: 'number' }).references(
            (): AnySQLiteColumn => TransactionEntityTable.id,
            { onDelete: 'set null' }
        ),
        consolidationType: text('consolidation_type', {
            enum: convertEnumToDrizzleEnum(TransactionConsolidationTypeEnum)
        }).$type<TransactionConsolidationTypeEnum>(),
        refundAutoPairDisabled: int('refund_auto_pair_disabled', { mode: 'boolean' }).notNull().default(false),
        fundAccountId: int('fund_account_id', { mode: 'number' }).references(() => AccountEntityTable.id, { onDelete: 'set null' }),
        yieldKind: text('yield_kind', { enum: convertEnumToDrizzleEnum(YieldKindEnum) }).$type<YieldKindEnum>(),
        yieldSourceAccountId: int('yield_source_account_id', { mode: 'number' }).references(() => AccountEntityTable.id, {
            onDelete: 'set null'
        }),
        operatedWeekday: int('operated_weekday', { mode: 'number' })
            .generatedAlwaysAs(sql`CAST(strftime('%w', operated_at, 'unixepoch') AS INTEGER)`, { mode: 'virtual' })
            .notNull(),
        operatedMinuteOfDay: int('operated_minute_of_day', { mode: 'number' })
            .generatedAlwaysAs(
                sql`CAST(strftime('%H', operated_at, 'unixepoch') AS INTEGER) * 60 + CAST(strftime('%M', operated_at, 'unixepoch') AS INTEGER)`,
                { mode: 'virtual' }
            )
            .notNull()
    }),
    table => [
        syncIdentityUniqueIndex('transactions', table),
        index('transactions_operated_at_idx')
            .on(table.operatedAt)
            .where(sql`${table.deletedAt} IS NULL`),
        index('transactions_visible_operated_idx')
            .on(table.operatedAt)
            .where(sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL`),
        index('transactions_consolidation_parent_idx')
            .on(table.consolidationParentTransactionId)
            .where(sql`${table.consolidationParentTransactionId} IS NOT NULL`),
        index('transactions_visible_type_operated_idx')
            .on(table.type, table.operatedAt)
            .where(sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL`),
        index('transactions_visible_type_from_operated_idx')
            .on(table.type, table.fromAccountId, table.operatedAt)
            .where(
                sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL AND ${table.fromAccountId} IS NOT NULL`
            ),
        index('transactions_visible_type_to_operated_idx')
            .on(table.type, table.toAccountId, table.operatedAt)
            .where(
                sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL AND ${table.toAccountId} IS NOT NULL`
            ),
        index('transactions_fund_account_idx')
            .on(table.fundAccountId)
            .where(sql`${table.fundAccountId} IS NOT NULL`),
        index('transactions_yield_kind_idx')
            .on(table.yieldKind, table.operatedAt)
            .where(sql`${table.yieldKind} IS NOT NULL`),
        index('transactions_yield_source_idx')
            .on(table.yieldSourceAccountId)
            .where(sql`${table.yieldSourceAccountId} IS NOT NULL`),
        index('transactions_from_account_idx')
            .on(table.fromAccountId)
            .where(sql`${table.fromAccountId} IS NOT NULL`),
        index('transactions_to_account_idx')
            .on(table.toAccountId)
            .where(sql`${table.toAccountId} IS NOT NULL`),
        index('transactions_external_idx')
            .on(table.externalSource, table.externalId)
            .where(sql`${table.externalId} IS NOT NULL AND ${table.deletedAt} IS NULL`),
        index('transactions_deleted_external_idx')
            .on(table.externalSource, table.externalId)
            .where(sql`${table.deletedAt} IS NOT NULL AND ${table.externalId} IS NOT NULL`),
        index('transactions_weekday_type_idx')
            .on(table.operatedWeekday, table.type)
            .where(sql`${table.deletedAt} IS NULL`),
        index('transactions_minute_of_day_idx')
            .on(table.operatedMinuteOfDay)
            .where(sql`${table.deletedAt} IS NULL`),
        index('transactions_active_idx')
            .on(table.id)
            .where(sql`${table.deletedAt} IS NULL`),
        index('transactions_pending_merchant_idx')
            .on(sql`${table.operatedAt} DESC`)
            .where(sql`${table.needsEmbedding} = 1 AND ${table.deletedAt} IS NULL AND ${table.title} != ''`),
        index('transactions_pending_comment_idx')
            .on(sql`${table.operatedAt} DESC`)
            .where(sql`${table.needsEmbedding} = 1 AND ${table.deletedAt} IS NULL AND ${table.title} = '' AND ${table.comment} != ''`),
        index('transactions_pending_embedding_idx')
            .on(table.id)
            .where(sql`${table.needsEmbedding} = 1 AND ${table.deletedAt} IS NULL`),
        index('transactions_visible_consolidation_type_operated_idx')
            .on(table.consolidationType, table.operatedAt)
            .where(
                sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL AND ${table.consolidationType} IS NOT NULL`
            ),
        index('transactions_visible_external_source_type_operated_idx')
            .on(table.externalSource, table.type, table.operatedAt)
            .where(
                sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL AND ${table.externalSource} IS NOT NULL`
            ),
        index('transactions_sync_id_idx')
            .on(table.syncId)
            .where(sql`${table.syncId} IS NOT NULL`),
        index('transactions_pattern_match_idx')
            .on(table.type, table.operatedWeekday, table.operatedMinuteOfDay)
            .where(sql`${table.deletedAt} IS NULL AND ${table.consolidationParentTransactionId} IS NULL`)
    ]
);
