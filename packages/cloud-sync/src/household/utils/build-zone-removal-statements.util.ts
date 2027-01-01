import { PERSONAL_SYNC_ZONE } from '@budgie/contracts';

import { CATEGORY_DEPENDENT_TABLES } from '../../mapping/constant/category-dependent-tables.constant';

const DELETION_ORDER = ['transactions', 'debt_events', 'recurring_series', 'budgets', 'rules', 'accounts'] as const;
const REMAINING_TABLES = ['categories', 'tags', 'bank_integrations', 'sync_record', 'sync_outbox', 'sync_pending'] as const;

export const buildZoneRemovalStatements = (databasePrefix: string, zones: string): readonly string[] => {
    const zoneFilter = `sync_zone ${zones}`;
    const removedIds = (tableName: string): string => `SELECT id FROM ${databasePrefix}${tableName} WHERE ${zoneFilter}`;
    const removedAccountIds = removedIds('accounts');
    const hasPrivateHalf = `transactions.sync_zone = '${PERSONAL_SYNC_ZONE}' AND EXISTS (SELECT 1 FROM ${databasePrefix}transaction_entries own
        WHERE (own.transaction_id = transactions.id OR own.original_transaction_id = transactions.id) AND own.account_id NOT IN (${removedAccountIds}))`;

    return [
        `UPDATE ${databasePrefix}debt_events SET transaction_id = NULL, transaction_entry_id = NULL
            WHERE NOT (${zoneFilter}) AND transaction_id IN (${removedIds('transactions')})`,
        ...['from_account_id', 'to_account_id'].map(
            column =>
                `UPDATE ${databasePrefix}transactions SET ${column} = NULL WHERE ${column} IN (${removedAccountIds}) AND ${hasPrivateHalf}`
        ),
        `UPDATE ${databasePrefix}settings SET default_account_id = NULL WHERE default_account_id IN (${removedAccountIds})`,
        `DELETE FROM ${databasePrefix}account_balances WHERE account_id IN (${removedAccountIds})`,
        ...CATEGORY_DEPENDENT_TABLES.map(
            tableName => `DELETE FROM ${databasePrefix}${tableName} WHERE category_id IN (${removedIds('categories')})`
        ),
        ...DELETION_ORDER.map(tableName => `DELETE FROM ${databasePrefix}${tableName} WHERE ${zoneFilter}`),
        `UPDATE ${databasePrefix}transaction_entries SET category_id = NULL WHERE category_id IN (${removedIds('categories')})`,
        ...REMAINING_TABLES.map(tableName => `DELETE FROM ${databasePrefix}${tableName} WHERE ${zoneFilter}`),
        `DELETE FROM ${databasePrefix}sync_zone_registry WHERE zone_label ${zones}`
    ];
};
