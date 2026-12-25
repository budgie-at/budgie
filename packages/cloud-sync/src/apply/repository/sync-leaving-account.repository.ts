import {
    AccountEntityTable,
    buildHouseholdOwnershipSql,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

const namesAccount = (alias: string) => `(COALESCE(${alias}.from_account_id, 0) = ?1 OR COALESCE(${alias}.to_account_id, 0) = ?1)`;
const isEntryOf = (entry: string, alias: string) =>
    `${entry}.deleted_at IS NULL AND ${alias}.id = COALESCE(${entry}.original_transaction_id, ${entry}.transaction_id)`;

export class SyncLeavingAccountRepository extends Context.Service<SyncLeavingAccountRepository>()(
    '@budgie/cloud-sync/SyncLeavingAccountRepository',
    {
        make: Effect.sync(() => {
            const write = (tableName: string, type: 'update' | 'delete', sql: string, params: (string | number)[]) =>
                Db.mutation(
                    { type, tables: [tableName] },
                    Db.query(db => db.$client.unsafe(sql, params))
                );

            return {
                isOwnShared: (accountLocalId: number) =>
                    Db.query(db =>
                        db
                            .select({ id: AccountEntityTable.id })
                            .from(AccountEntityTable)
                            .where(
                                and(
                                    eq(AccountEntityTable.id, accountLocalId),
                                    eq(AccountEntityTable.syncZone, HOUSEHOLD_SYNC_ZONE),
                                    buildHouseholdOwnershipSql(SyncRecordTypeEnum.ACCOUNT)
                                )
                            )
                    ).pipe(Effect.map(isNotEmptyArray)),
                findPrivateHalves: (accountLocalId: number) =>
                    Db.unsafeRead<{ readonly id: number; readonly isCounted: number }>(
                        `SELECT t.id, MIN(EXISTS (SELECT 1 FROM transactions twin INNER JOIN transaction_entries copy ON ${isEntryOf('copy', 'twin')}
                                WHERE twin.id <> t.id AND twin.deleted_at IS NULL AND copy.account_id = own.account_id
                                    AND COALESCE(twin.consolidation_parent_transaction_id, twin.id) = COALESCE(t.consolidation_parent_transaction_id, t.id)
                                    AND (twin.sync_id < t.sync_id OR NOT ${namesAccount('twin')}))) AS isCounted
                        FROM transactions t INNER JOIN accounts a ON a.id = ?1 AND a.sync_zone = '${HOUSEHOLD_SYNC_ZONE}'
                        INNER JOIN transaction_entries own ON ${isEntryOf('own', 't')} AND own.account_id <> ?1
                        WHERE ${namesAccount('t')} AND t.sync_zone = '${PERSONAL_SYNC_ZONE}' AND t.deleted_at IS NULL GROUP BY t.id`,
                        [accountLocalId]
                    ),
                removeTransactions: (transactionIds: readonly number[]) =>
                    write('transactions', 'delete', 'DELETE FROM transactions WHERE id IN (SELECT value FROM json_each(?1))', [
                        JSON.stringify(transactionIds)
                    ]),
                removeAccountFrom: (transactionIds: readonly number[], accountLocalId: number) =>
                    Effect.andThen(
                        write(
                            'transaction_entries',
                            'delete',
                            'DELETE FROM transaction_entries WHERE transaction_id IN (SELECT value FROM json_each(?1)) AND account_id = ?2',
                            [JSON.stringify(transactionIds), accountLocalId]
                        ),
                        write(
                            'transactions',
                            'update',
                            `UPDATE transactions SET from_account_id = NULLIF(from_account_id, ?2), to_account_id = NULLIF(to_account_id, ?2)
                            WHERE id IN (SELECT value FROM json_each(?1))`,
                            [JSON.stringify(transactionIds), accountLocalId]
                        )
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(SyncLeavingAccountRepository, SyncLeavingAccountRepository.make);
}
