import {
    AccountEntityTable,
    buildHouseholdOwnershipSql,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SyncRecordTypeEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

const namesAccount = (alias: string) => `(COALESCE(${alias}.from_account_id, 0) = ?1 OR COALESCE(${alias}.to_account_id, 0) = ?1)`;
const isEntryOf = (entry: string, alias: string) =>
    `${entry}.deleted_at IS NULL AND ${alias}.id = COALESCE(${entry}.original_transaction_id, ${entry}.transaction_id)`;

const hasTwinEntry = (condition: string) =>
    `EXISTS (SELECT 1 FROM family mine INNER JOIN family other ON other.rootId = mine.rootId AND other.id <> mine.id
        INNER JOIN transactions twin ON twin.id = other.id AND twin.deleted_at IS NULL
        INNER JOIN transaction_entries copy ON ${isEntryOf('copy', 'twin')} AND copy.account_id = own.account_id
        WHERE mine.id = t.id AND (twin.sync_id < t.sync_id OR NOT ${namesAccount('twin')}) AND ${condition})`;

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
                isSomeoneElses: (sharedPayload: string, sharedAccounts: readonly string[], personalAccounts: readonly string[]) =>
                    Db.unsafeRead<{ readonly isOther: number }>(
                        `WITH owner(id, isNamedHere) AS (
                            SELECT json_extract(?1, '$.encryptedFields.ownerId'), 1 WHERE json_extract(?1, '$.encryptedFields.ownerId') IS NOT NULL
                            UNION ALL SELECT json_extract(r.payload, '$.encryptedFields.ownerId'), account.value IN (SELECT value FROM json_each(?3))
                                FROM json_each(?2) account
                                LEFT JOIN sync_record r ON r.sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND r.sync_id = account.value
                                WHERE json_extract(?1, '$.encryptedFields.ownerId') IS NULL),
                        me(id) AS (SELECT cloud_user_record_name FROM settings ORDER BY settings.id LIMIT 1)
                        SELECT COALESCE(SUM(id IS NULL OR (id IS (SELECT id FROM me) AND isNamedHere)) = 0
                            AND SUM(id IS NOT (SELECT id FROM me)) > 0, 0) AS isOther FROM owner`,
                        [sharedPayload, JSON.stringify(sharedAccounts), JSON.stringify(personalAccounts)]
                    ).pipe(Effect.map(([{ isOther }]) => isOther === 1)),
                findUnseenShare: (accountSyncIds: readonly string[]) =>
                    Db.unsafeRead<{ readonly syncId: string }>(
                        `WITH named(sync_id) AS (SELECT value FROM json_each(?1))
                        SELECT sync_id AS syncId FROM accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND sync_id IN named
                            AND NOT EXISTS (SELECT 1 FROM accounts WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND sync_id IN named)
                            AND NOT EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND sync_id IN named)
                        LIMIT 1`,
                        [JSON.stringify(accountSyncIds)]
                    ).pipe(Effect.map(rows => rows.at(0)?.syncId ?? null)),
                hasLeftTransfer: (accountSyncId: string, transactionSyncId: string, isDeletion: boolean) =>
                    Db.unsafeRead<{ readonly found: number }>(
                        `SELECT 1 AS found FROM sync_record WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND sync_id = ?1
                            AND record_type = '${SYNC_DELETED_RECORD_TYPE}' AND NOT EXISTS (SELECT 1 FROM accounts WHERE sync_id = ?1)
                            AND (?3 OR EXISTS (SELECT 1 FROM transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND sync_id = ?2
                                AND type = '${TransactionTypeEnum.TRANSFER}' AND (from_account_id IS NULL) <> (to_account_id IS NULL)))`,
                        [accountSyncId, transactionSyncId, Number(isDeletion)]
                    ).pipe(Effect.map(isNotEmptyArray)),
                findMergeFamilies: (accountLocalIds: readonly number[]) =>
                    Db.unsafeRead<{ readonly id: number; readonly rootId: number }>(
                        `WITH RECURSIVE family(id, rootId) AS (
                            SELECT id, id FROM transactions WHERE consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL
                            UNION ALL SELECT s.id, rootId FROM family INNER JOIN transactions s ON s.consolidation_parent_transaction_id = family.id)
                        SELECT id, rootId FROM family
                        WHERE rootId IN (SELECT rootId FROM family INNER JOIN transactions t ON t.id = family.id
                            INNER JOIN json_each(?1) leaving ON leaving.value IN (t.from_account_id, t.to_account_id))`,
                        [JSON.stringify(accountLocalIds)]
                    ),
                findPrivateHalves: (accountLocalId: number, families: readonly { readonly id: number; readonly rootId: number }[]) =>
                    Db.unsafeRead<{ readonly id: number; readonly isCounted: number; readonly hasUncountedFee: number }>(
                        `WITH family AS MATERIALIZED (
                            SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.rootId') AS rootId FROM json_each(?2))
                        SELECT t.id, COALESCE(MIN(CASE WHEN own.type <> '${TransactionEntryTypeEnum.FEE}' THEN ${hasTwinEntry('TRUE')} END), 0) AS isCounted,
                            COALESCE(MAX(own.type = '${TransactionEntryTypeEnum.FEE}' AND NOT ${hasTwinEntry(
                                `(copy.type = own.type OR copy.amount >= own.amount + (SELECT SUM(principal.amount) FROM transaction_entries principal
                                    WHERE ${isEntryOf('principal', 't')} AND principal.account_id = own.account_id AND principal.type <> own.type))`
                            )}), 0) AS hasUncountedFee
                        FROM transactions t INNER JOIN accounts a ON a.id = ?1 AND a.sync_zone = '${HOUSEHOLD_SYNC_ZONE}'
                        LEFT JOIN transaction_entries own ON ${isEntryOf('own', 't')} AND own.account_id <> ?1
                        WHERE ${namesAccount('t')} AND t.sync_zone = '${PERSONAL_SYNC_ZONE}' AND (own.id IS NOT NULL OR t.deleted_at IS NOT NULL)
                        GROUP BY t.id`,
                        [accountLocalId, JSON.stringify(families)]
                    ),
                keepOnlyFees: (transactionIds: readonly number[]) =>
                    write(
                        'transaction_entries',
                        'delete',
                        `DELETE FROM transaction_entries WHERE transaction_id IN (SELECT value FROM json_each(?1)) AND type <> '${TransactionEntryTypeEnum.FEE}'`,
                        [JSON.stringify(transactionIds)]
                    ),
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
