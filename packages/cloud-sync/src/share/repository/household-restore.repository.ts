import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SyncRecordTypeEnum
} from '@budgie/contracts';

import type { HouseholdRowIdentityInterface } from '../interface/household-row-identity.interface';
import type { makeHouseholdLabelQueries } from './household-label.repository';

export const makeHouseholdRestoreQueries = ({
    select,
    execute
}: Pick<ReturnType<typeof makeHouseholdLabelQueries>, 'select' | 'execute'>) => {
    const findUnconfirmedShares = <T extends object>(tableName: string, recordType: SyncRecordTypeEnum, column: string) =>
        select<HouseholdRowIdentityInterface & T>(
            `SELECT item.id, item.sync_id AS syncId, item.sync_zone AS syncZone, item.${column}
            FROM ${tableName} item JOIN sync_outbox queued ON queued.sync_zone = item.sync_zone AND queued.sync_id = item.sync_id
            WHERE item.sync_zone = ? AND queued.record_type = ? AND queued.operation = 'SAVE'
                AND EXISTS (SELECT 1 FROM json_each(queued.changed_columns) WHERE value = ?)
                AND NOT EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = item.sync_zone AND sync_id = item.sync_id AND record_type <> ?)`,
            [HOUSEHOLD_SYNC_ZONE, recordType, `${SYNC_MOVED_FROM_MARKER_PREFIX}${PERSONAL_SYNC_ZONE}`, SYNC_DELETED_RECORD_TYPE]
        );

    return {
        findUnconfirmedAccountShares: findUnconfirmedShares<{ readonly integrationId: number | null }>(
            'accounts',
            SyncRecordTypeEnum.ACCOUNT,
            'integration_id AS integrationId'
        ),
        findUnconfirmedBudgetShares: findUnconfirmedShares<{ readonly tagId: number | null }>(
            'budgets',
            SyncRecordTypeEnum.BUDGET,
            'tag_id AS tagId'
        ),
        findPendingMoves: select<{ readonly syncId: string; readonly recordType: SyncRecordTypeEnum }>(
            `SELECT p.sync_id AS syncId, p.record_type AS recordType FROM sync_pending p
                LEFT JOIN sync_record r ON r.sync_zone = p.sync_zone AND r.sync_id = p.sync_id
                WHERE p.sync_zone = ? AND (r.sync_id IS NULL OR (r.record_type = p.record_type AND r.updated_at = 0))
                    AND json_extract(p.payload, '$.encryptedFields.movedTo') = ?
                    AND json_extract(p.payload, '$.encryptedFields.deletedAt') IS NOT NULL`,
            [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
        ),
        findMissingSharedAccounts: (syncIds: readonly string[]) =>
            select<HouseholdRowIdentityInterface & { readonly integrationId: number | null }>(
                `SELECT a.id, a.sync_id AS syncId, a.sync_zone AS syncZone, a.integration_id AS integrationId FROM accounts a
                    JOIN sync_record personal ON personal.sync_zone = ?1 AND personal.sync_id = a.sync_id
                    JOIN sync_record shared ON shared.sync_zone = a.sync_zone AND shared.sync_id = a.sync_id
                    WHERE a.sync_zone = ?2 AND a.sync_id IN (SELECT value FROM json_each(?3))
                        AND shared.record_type = ?4
                        AND (json_type(shared.payload, '$.encryptedFields.ownerId') = 'null' OR
                            json_extract(shared.payload, '$.encryptedFields.ownerId') = (SELECT cloud_user_record_name FROM settings ORDER BY id LIMIT 1))
                        AND a.deleted_at IS NULL AND a.is_external = 0 AND a.integration_id IS NULL AND a.parent_id IS NULL
                        AND personal.record_type = ?4 AND personal.system_fields IS NOT NULL
                        AND json_extract(personal.payload, '$.encryptedFields.movedTo') = ?2
                        AND json_extract(personal.payload, '$.encryptedFields.deletedAt') IS NOT NULL
                        AND NOT EXISTS (SELECT 1 FROM accounts WHERE sync_zone = ?1 AND sync_id = a.sync_id)
                        AND NOT EXISTS (SELECT 1 FROM accounts WHERE parent_id = a.id)
                        AND NOT EXISTS (SELECT 1 FROM debt_events WHERE debt_account_id = a.id)
                        AND NOT EXISTS (SELECT 1 FROM rule_actions WHERE account_id = a.id)
                        AND EXISTS (SELECT 1 FROM transaction_entries WHERE account_id = a.id AND deleted_at IS NULL)
                        AND NOT EXISTS (SELECT 1 FROM transaction_entries e JOIN transactions t ON t.id IN (e.transaction_id, e.original_transaction_id)
                            WHERE e.account_id = a.id AND (t.deleted_at IS NOT NULL OR t.type NOT IN ('EXPENSE', 'INCOME', 'ADJUSTMENT')
                                OR t.sync_zone NOT IN (?1, ?2) OR e.sync_zone NOT IN (?1, ?2)
                                OR t.from_account_id <> a.id OR t.to_account_id <> a.id OR t.fund_account_id <> a.id OR t.yield_source_account_id <> a.id
                                OR EXISTS (SELECT 1 FROM transaction_entries other WHERE other.account_id <> a.id
                                    AND (other.transaction_id = t.id OR other.original_transaction_id = t.id))
                                OR EXISTS (SELECT 1 FROM sync_record WHERE sync_id = t.sync_id)
                                OR EXISTS (SELECT 1 FROM sync_pending WHERE sync_zone IN (?1, ?2) AND sync_id = t.sync_id)))`,
                [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, JSON.stringify(syncIds), SyncRecordTypeEnum.ACCOUNT]
            ),
        removeRecoveredDeletes: (accountIds: readonly number[]) =>
            execute(
                ['sync_outbox'],
                `WITH recovered(id) AS (SELECT value FROM json_each(?))
                DELETE FROM sync_outbox WHERE sync_zone = ? AND operation = 'DELETE' AND sync_id IN (
                    SELECT sync_id FROM accounts WHERE id IN recovered
                    UNION ALL SELECT t.sync_id FROM transaction_entries e JOIN transactions t ON t.id IN (e.transaction_id, e.original_transaction_id)
                        WHERE e.account_id IN recovered)`,
                [JSON.stringify(accountIds), HOUSEHOLD_SYNC_ZONE]
            ),
        findAccountsWithLocalPayments: (syncIds: readonly string[]) =>
            select<{ readonly syncId: string; readonly syncZone: string }>(
                `SELECT a.sync_id AS syncId, a.sync_zone AS syncZone FROM accounts a
                    WHERE a.sync_zone = ? AND a.sync_id IN (SELECT value FROM json_each(?))
                        AND EXISTS (SELECT 1 FROM transaction_entries e JOIN transactions t ON t.id IN (e.transaction_id, e.original_transaction_id)
                            WHERE e.account_id = a.id AND t.deleted_at IS NULL AND e.deleted_at IS NULL
                                AND NOT EXISTS (SELECT 1 FROM sync_record s WHERE s.sync_zone = t.sync_zone AND s.sync_id = t.sync_id)
                                AND NOT EXISTS (SELECT 1 FROM sync_pending p WHERE p.sync_zone = t.sync_zone AND p.sync_id = t.sync_id))`,
                [PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)]
            ),
        findSeparateRecords: (syncIds: readonly string[]) =>
            select<{ readonly syncId: string }>(
                `WITH candidates(sync_id) AS (SELECT value FROM json_each(?3))
                    SELECT personal.sync_id AS syncId FROM transactions personal
                    JOIN transactions shared ON shared.sync_zone = ?1 AND shared.sync_id = personal.sync_id
                    WHERE personal.sync_zone = ?2 AND personal.sync_id IN candidates
                    UNION ALL
                    SELECT personal.sync_id AS syncId FROM accounts personal
                    JOIN accounts shared ON shared.sync_zone = ?1 AND shared.sync_id = personal.sync_id
                    WHERE personal.sync_zone = ?2 AND personal.sync_id IN candidates`,
                [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)]
            )
    };
};
