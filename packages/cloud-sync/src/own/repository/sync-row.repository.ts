import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { CATEGORY_DEPENDENT_TABLES } from '../../mapping/constant/category-dependent-tables.constant';

import type { SyncLocalIdInterface } from '../../apply/interface/sync-local-id.interface';
import type { SyncCellType } from '../../apply/type/sync-cell.type';

export class SyncRowRepository extends Context.Service<SyncRowRepository>()('@budgie/cloud-sync/SyncRowRepository', {
    make: Effect.sync(() => {
        const listed = 'IN (SELECT value FROM json_each(?1))';
        const ownedLines = `(original_transaction_id ${listed} OR (original_transaction_id IS NULL AND transaction_id ${listed}))`;

        const change = <T extends object>(tableName: string, statement: string, parameters: readonly string[]) =>
            Db.mutation(
                { type: 'update', tables: [tableName] },
                Db.query(db => db.$client.unsafe<T>(statement, [...parameters]))
            );

        return {
            upsert: (tableName: string, columns: readonly string[], rows: readonly (readonly SyncCellType[])[]) =>
                change<SyncLocalIdInterface & { readonly syncId: string }>(
                    tableName,
                    `INSERT OR REPLACE INTO "${tableName}" (${columns.map(column => `"${column}"`).join(', ')})
                    SELECT ${columns.map((_column, index) => `json_extract(value, '$[${index}]')`).join(', ')} FROM json_each(?) WHERE true
                    ON CONFLICT (sync_zone, sync_id) DO UPDATE SET ${columns
                        .filter(column => column !== 'token')
                        .map(column => `"${column}" = excluded."${column}"`)
                        .join(', ')}
                    RETURNING rowid AS localId, sync_id AS syncId`,
                    [JSON.stringify(rows)]
                ),
            setReferences: (tableName: string, column: string, references: readonly (readonly [number, number | null])[]) =>
                change(
                    tableName,
                    `UPDATE "${tableName}" SET "${column}" = json_extract(item.value, '$[1]') FROM json_each(?) item
                    WHERE "${tableName}".rowid = json_extract(item.value, '$[0]') AND "${column}" IS NOT json_extract(item.value, '$[1]')`,
                    [JSON.stringify(references)]
                ),
            deleteAbsentChildren: (tableName: string, parentColumn: string, parentIds: readonly number[], syncIds: readonly string[]) =>
                change(
                    tableName,
                    `DELETE FROM "${tableName}" WHERE ${tableName === 'transaction_entries' ? ownedLines : `"${parentColumn}" ${listed}`}
                    AND sync_id NOT IN (SELECT value FROM json_each(?2))`,
                    [JSON.stringify(parentIds), JSON.stringify(syncIds)]
                ),
            findAccountIds: (transactionIds: readonly number[]) =>
                Effect.map(
                    Db.unsafeRead<{ readonly accountId: number }>(
                        `SELECT DISTINCT account_id AS accountId FROM transaction_entries WHERE ${ownedLines} OR transaction_id ${listed}
                        UNION SELECT debt_account_id FROM debt_events WHERE transaction_id ${listed}`,
                        [JSON.stringify(transactionIds)]
                    ),
                    rows => rows.map(({ accountId }) => accountId)
                ),
            findDebtAccountIds: (debtEventIds: readonly number[]) =>
                Effect.map(
                    Db.unsafeRead<{ readonly accountId: number }>(
                        `SELECT DISTINCT debt_account_id AS accountId FROM debt_events WHERE id ${listed}`,
                        [JSON.stringify(debtEventIds)]
                    ),
                    rows => rows.map(({ accountId }) => accountId)
                ),
            findTransactionIdsOf: (accountIds: readonly number[]) =>
                Effect.map(
                    Db.unsafeRead<SyncLocalIdInterface>(
                        `SELECT id AS localId FROM transactions WHERE from_account_id ${listed} OR to_account_id ${listed}
                        UNION SELECT COALESCE(original_transaction_id, transaction_id) FROM transaction_entries WHERE account_id ${listed}`,
                        [JSON.stringify(accountIds)]
                    ),
                    rows => rows.map(({ localId }) => localId)
                ),
            removeTransactions: (transactionIds: readonly number[]) => {
                const parameters = [JSON.stringify(transactionIds)];

                return Effect.all(
                    [
                        change('transaction_entries', `DELETE FROM transaction_entries WHERE ${ownedLines}`, parameters),
                        change(
                            'transaction_entries',
                            `UPDATE transaction_entries SET transaction_id = original_transaction_id, original_transaction_id = NULL
                            WHERE transaction_id ${listed}`,
                            parameters
                        ),
                        change(
                            'debt_events',
                            `UPDATE debt_events SET transaction_id = NULL, transaction_entry_id = NULL WHERE transaction_id ${listed}`,
                            parameters
                        ),
                        change('transactions', `DELETE FROM transactions WHERE id ${listed}`, parameters)
                    ],
                    { discard: true }
                );
            },
            removeRows: (tableName: string, localIds: readonly number[]) =>
                Effect.forEach(
                    [
                        ...(tableName === 'categories'
                            ? [
                                  ['transaction_entries', `UPDATE transaction_entries SET category_id = NULL WHERE category_id ${listed}`],
                                  ...CATEGORY_DEPENDENT_TABLES.map(each => [each, `DELETE FROM "${each}" WHERE category_id ${listed}`])
                              ]
                            : []),
                        [tableName, `DELETE FROM "${tableName}" WHERE id ${listed}`]
                    ],
                    ([table, statement]) => change(table, statement, [JSON.stringify(localIds)]),
                    { discard: true }
                ),
            removeAccounts: (accountIds: readonly number[]) =>
                Effect.forEach(
                    [
                        ['settings', `UPDATE settings SET default_account_id = NULL WHERE default_account_id ${listed}`],
                        ['account_balances', `DELETE FROM account_balances WHERE account_id ${listed}`],
                        ['accounts', `DELETE FROM accounts WHERE id ${listed}`]
                    ],
                    ([tableName, statement]) => change(tableName, statement, [JSON.stringify(accountIds)]),
                    { discard: true }
                ),
            clearArchivedDefault: change(
                'settings',
                `UPDATE settings SET default_account_id = NULL
                WHERE default_account_id IN (SELECT id FROM accounts WHERE deleted_at IS NOT NULL)`,
                []
            ),
            removeActionsOfGoneLabels: change(
                'rule_actions',
                `DELETE FROM rule_actions WHERE category_id IN (SELECT id FROM categories WHERE deleted_at IS NOT NULL)
                OR tag_id IN (SELECT id FROM tags WHERE deleted_at IS NOT NULL)`,
                []
            ),
            refreshSearch: (tableName: string, localIds: readonly number[]) =>
                change(tableName, `UPDATE "${tableName}" SET title_search = lower(title) WHERE id ${listed}`, [JSON.stringify(localIds)])
        };
    })
}) {
    static readonly layer = Layer.effect(SyncRowRepository, SyncRowRepository.make);
}
