import {
    AccountEntityTable,
    buildHouseholdOwnershipSql,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SyncOutboxOperationEnum,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { and, eq, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

export class SyncAccountOwnershipRepository extends Context.Service<SyncAccountOwnershipRepository>()(
    '@budgie/cloud-sync/SyncAccountOwnershipRepository',
    {
        make: Effect.succeed({
            ownsMoveAccounts: (accountIds: ReadonlySet<number>) =>
                Db.query(db =>
                    db
                        .select({ id: AccountEntityTable.id })
                        .from(AccountEntityTable)
                        .where(and(inArray(AccountEntityTable.id, [...accountIds]), buildHouseholdOwnershipSql(SyncRecordTypeEnum.ACCOUNT)))
                ).pipe(Effect.map(rows => rows.length === accountIds.size)),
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
            isSomeoneElses: (
                sharedPayload: string,
                sharedAccounts: readonly string[],
                personalAccounts: readonly string[],
                isEachAccountChecked: boolean
            ) =>
                Db.unsafeRead<{
                    readonly isMine: number;
                    readonly isUnowned: number;
                    readonly isNamedHere: number;
                    readonly isPrivateHere: number;
                }>(
                    `WITH owner(id, isNamedHere, isPrivateHere) AS (
                        SELECT json_extract(?1, '$.encryptedFields.ownerId'), 1, 0 WHERE json_extract(?1, '$.encryptedFields.ownerId') IS NOT NULL
                        UNION ALL SELECT json_extract(r.payload, '$.encryptedFields.ownerId'), account.value IN (SELECT value FROM json_each(?3)),
                                EXISTS (SELECT 1 FROM accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND sync_id = account.value)
                            FROM json_each(?2) account
                            LEFT JOIN sync_record r ON r.sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND r.sync_id = account.value
                            WHERE json_extract(?1, '$.encryptedFields.ownerId') IS NULL),
                    me(id) AS (SELECT cloud_user_record_name FROM settings ORDER BY settings.id LIMIT 1)
                    SELECT id IS (SELECT id FROM me) AS isMine, id IS NULL AS isUnowned, isNamedHere, isPrivateHere FROM owner`,
                    [sharedPayload, JSON.stringify(sharedAccounts), JSON.stringify(personalAccounts)]
                ).pipe(
                    Effect.map(owners => {
                        const others = owners.filter(({ isMine }) => isMine === 0);
                        const isMaybeMine = owners.some(
                            ({ isMine, isUnowned, isNamedHere }) => isNamedHere === 1 && (isMine === 1 || isUnowned === 1)
                        );

                        return (
                            (isNotEmptyArray(others) && !isMaybeMine) ||
                            (isEachAccountChecked &&
                                others.some(
                                    ({ isUnowned, isNamedHere, isPrivateHere }) =>
                                        isNamedHere === 0 || (isUnowned === 0 && isPrivateHere === 1)
                                ))
                        );
                    })
                ),
            findAccountsOf: (transactionId: number) =>
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT sync_id AS syncId FROM accounts WHERE id IN (
                        SELECT from_account_id FROM transactions WHERE id = ?1 UNION SELECT to_account_id FROM transactions WHERE id = ?1
                        UNION SELECT account_id FROM transaction_entries WHERE transaction_id = ?1 OR original_transaction_id = ?1)`,
                    [transactionId]
                ).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId))),
            hasPrivateDestination: (ruleId: number, sharedAccountIds: readonly string[]) =>
                Db.unsafeRead<{ readonly id: number }>(
                    `SELECT a.id FROM rule_actions r INNER JOIN accounts a ON a.id = r.account_id
                        WHERE r.rule_id = ? AND r.deleted_at IS NULL AND a.sync_zone = '${PERSONAL_SYNC_ZONE}'
                            AND a.sync_id NOT IN (SELECT value FROM json_each(?))`,
                    [ruleId, JSON.stringify(sharedAccountIds)]
                ).pipe(Effect.map(isNotEmptyArray)),
            findQueuedPersonalAccount: (transactionId: number) =>
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT a.sync_id AS syncId FROM transactions t
                        INNER JOIN sync_outbox o ON o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id
                        INNER JOIN accounts a ON a.id IN (t.from_account_id, t.to_account_id)
                        WHERE t.id = ? AND o.operation = '${SyncOutboxOperationEnum.SAVE}' AND o.changed_columns LIKE '%"transaction_entries"%'
                            AND a.sync_zone = '${PERSONAL_SYNC_ZONE}' AND a.deleted_at IS NULL
                            AND ((a.id = t.from_account_id AND o.changed_columns LIKE '%"from_account_id"%')
                                OR (a.id = t.to_account_id AND o.changed_columns LIKE '%"to_account_id"%'))
                        LIMIT 1`,
                    [transactionId]
                ).pipe(Effect.map(rows => rows.at(0)?.syncId ?? null)),
            findUnseenShare: (accountSyncIds: readonly string[]) =>
                Db.unsafeRead<{ readonly syncId: string; readonly isUnshared: number }>(
                    `WITH named(sync_id) AS (SELECT value FROM json_each(?1))
                    SELECT a.sync_id AS syncId, r.sync_id IS NOT NULL AS isUnshared FROM accounts a
                        LEFT JOIN sync_record r ON r.sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND r.sync_id = a.sync_id
                        WHERE a.sync_zone = '${PERSONAL_SYNC_ZONE}' AND a.sync_id IN named
                            AND (r.sync_id IS NULL OR r.record_type = '${SYNC_DELETED_RECORD_TYPE}')
                            AND NOT EXISTS (SELECT 1 FROM accounts WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND sync_id = a.sync_id)
                    ORDER BY isUnshared LIMIT 1`,
                    [JSON.stringify(accountSyncIds)]
                ).pipe(Effect.map(rows => rows.at(0) ?? null))
        })
    }
) {
    static readonly layer = Layer.effect(SyncAccountOwnershipRepository, SyncAccountOwnershipRepository.make);
}
