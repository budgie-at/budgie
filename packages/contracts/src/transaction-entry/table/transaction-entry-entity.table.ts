import { sql } from 'drizzle-orm';
import { index, int, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { convertEnumToDrizzleEnum } from '../../@generic/utils/convert-enum-to-drizzle-enum.util';
import { withBaseEntityTableColumns } from '../../@generic/utils/with-base-entity-table-columns.util';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { CategoryEntityTable } from '../../category/table/category-entity.table';
import { syncIdentityUniqueIndex } from '../../cloud-sync/utils/sync-identity-unique-index.util';
import { withSyncIdentityColumns } from '../../cloud-sync/utils/with-sync-identity-columns.util';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { MccCategoryEntityTable } from '../../mcc-category/table/mcc-category-entity.table';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { CategorySourceEnum } from '../enum/category-source.enum';
import { TransactionEntryKindEnum } from '../enum/transaction-entry-kind.enum';
import { TransactionEntryTypeEnum } from '../enum/transaction-entry-type.enum';

export const TransactionEntryEntityTable = sqliteTable(
    'transaction_entries',
    withBaseEntityTableColumns({
        ...withSyncIdentityColumns(),
        type: text('type', { enum: convertEnumToDrizzleEnum(TransactionEntryTypeEnum) })
            .$type<TransactionEntryTypeEnum>()
            .notNull(),
        kind: text('kind', { enum: convertEnumToDrizzleEnum(TransactionEntryKindEnum) })
            .$type<TransactionEntryKindEnum>()
            .notNull()
            .default(TransactionEntryKindEnum.PRIMARY),
        accountId: int('account_id', { mode: 'number' })
            .notNull()
            .references(() => AccountEntityTable.id, { onDelete: 'cascade' }),
        categoryId: int('category_id', { mode: 'number' }).references(() => CategoryEntityTable.id, { onDelete: 'cascade' }),
        categorySource: text('category_source', { enum: convertEnumToDrizzleEnum(CategorySourceEnum) })
            .notNull()
            .default(CategorySourceEnum.USER)
            .$type<CategorySourceEnum>(),
        mccCategoryId: int('mcc_category_id', { mode: 'number' }).references(() => MccCategoryEntityTable.id, { onDelete: 'set null' }),
        sequence: int('sequence', { mode: 'number' }).notNull().default(0),
        transactionId: int('transaction_id', { mode: 'number' })
            .notNull()
            .references(() => TransactionEntityTable.id, { onDelete: 'cascade' }),
        amount: int('amount', { mode: 'number' }).notNull(),
        externalId: text('external_id'),
        exchangeRate: real('exchange_rate').notNull().default(1),
        baseInstrumentId: int('base_instrument_id', { mode: 'number' }).references(() => InstrumentEntityTable.id, {
            onDelete: 'set null'
        }),
        baseExchangeRate: real('base_exchange_rate'),
        baseAmount: int('base_amount', { mode: 'number' }),
        quotedInstrumentId: int('quoted_instrument_id', { mode: 'number' }).references(() => InstrumentEntityTable.id, {
            onDelete: 'set null'
        }),
        quotedAmount: int('quoted_amount', { mode: 'number' }),
        quotedUnitPrice: int('quoted_unit_price', { mode: 'number' }),
        operationInstrumentId: int('operation_instrument_id', { mode: 'number' }).references(() => InstrumentEntityTable.id, {
            onDelete: 'set null'
        }),
        operationAmount: int('operation_amount', { mode: 'number' }),
        toIban: text('to_iban'),
        providerBalance: int('provider_balance', { mode: 'number' }),
        originalTransactionId: int('original_transaction_id', { mode: 'number' }).references(() => TransactionEntityTable.id, {
            onDelete: 'set null'
        })
    }),
    table => [
        syncIdentityUniqueIndex('transaction_entries', table),
        index('transaction_entries_transaction_idx').on(table.transactionId),
        index('transaction_entries_account_idx').on(table.accountId),
        index('transaction_entries_account_external_idx')
            .on(table.accountId, table.externalId)
            .where(sql`${table.externalId} IS NOT NULL AND ${table.deletedAt} IS NULL`),
        index('transaction_entries_original_transaction_idx')
            .on(table.originalTransactionId)
            .where(sql`${table.originalTransactionId} IS NOT NULL`),
        index('transaction_entries_ledger_account_idx')
            .on(table.accountId)
            .where(sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL`),
        index('transaction_entries_live_account_created_idx')
            .on(table.accountId, table.createdAt)
            .where(sql`${table.deletedAt} IS NULL`),
        index('transaction_entries_live_account_amount_transaction_idx')
            .on(table.accountId, table.amount, table.transactionId)
            .where(sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL`),
        index('transaction_entries_live_transaction_account_amount_idx')
            .on(table.transactionId, table.accountId, table.amount)
            .where(sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL`),
        index('transaction_entries_category_idx')
            .on(table.categoryId)
            .where(sql`${table.categoryId} IS NOT NULL`),
        index('transaction_entries_uncategorized_transaction_idx')
            .on(table.transactionId)
            .where(sql`${table.categoryId} IS NULL AND ${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL`),
        index('transaction_entries_category_type_idx')
            .on(table.categoryId, table.type)
            .where(sql`${table.categoryId} IS NOT NULL`),
        index('transaction_entries_base_valuation_idx')
            .on(table.baseInstrumentId, table.baseAmount)
            .where(sql`${table.deletedAt} IS NULL`),
        index('transaction_entries_quote_idx')
            .on(table.quotedInstrumentId, table.quotedAmount)
            .where(sql`${table.deletedAt} IS NULL AND ${table.quotedInstrumentId} IS NOT NULL AND ${table.quotedAmount} IS NOT NULL`),
        index('transaction_entries_refund_tx_idx')
            .on(table.transactionId, table.type, table.amount)
            .where(sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NOT NULL`),
        index('transaction_entries_live_to_iban_idx')
            .on(table.toIban, table.transactionId)
            .where(
                sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL AND ${table.toIban} IS NOT NULL AND ${table.toIban} != ''`
            ),
        index('transaction_entries_live_non_unit_rate_idx')
            .on(table.transactionId)
            .where(sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL AND ${table.exchangeRate} != 1`),
        index('transaction_entries_mcc_category_idx')
            .on(table.mccCategoryId)
            .where(sql`${table.deletedAt} IS NULL AND ${table.mccCategoryId} IS NOT NULL`),
        index('transaction_entries_uncategorized_primary_idx')
            .on(table.transactionId, table.accountId)
            .where(
                sql`${table.categoryId} IS NULL AND ${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL AND ${table.kind} = 'PRIMARY' AND ${table.type} != 'FEE'`
            ),
        index('transaction_entries_category_live_idx')
            .on(table.categoryId, table.transactionId)
            .where(sql`${table.deletedAt} IS NULL AND ${table.categoryId} IS NOT NULL`),
        index('transaction_entries_account_base_instrument_idx')
            .on(table.accountId, table.baseInstrumentId, table.transactionId, table.type, table.baseAmount)
            .where(sql`${table.deletedAt} IS NULL AND ${table.originalTransactionId} IS NULL`)
    ]
);
