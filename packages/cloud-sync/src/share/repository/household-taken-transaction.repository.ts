import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { buildRemappedMembersSql } from '../utils/build-remapped-members-sql.util';

import type { HouseholdTransactionReferenceInterface } from '../interface/household-transaction-reference.interface';

export class HouseholdTakenTransactionRepository extends Context.Service<HouseholdTakenTransactionRepository>()(
    '@budgie/cloud-sync/HouseholdTakenTransactionRepository',
    {
        make: Effect.sync(() => {
            const renamedMemberSql = 'IIF(member.value = ?1, ?2, member.value)';

            return {
                findTaken: Db.unsafeRead<{ readonly id: number; readonly syncId: string; readonly accountSyncId: string }>(
                    `SELECT t.id, t.sync_id AS syncId, MIN(a.sync_id) AS accountSyncId
                    FROM transactions t
                    INNER JOIN transactions taken ON taken.sync_zone = ?2 AND taken.sync_id = t.sync_id
                    INNER JOIN transaction_entries e ON e.transaction_id = t.id OR e.original_transaction_id = t.id
                    INNER JOIN accounts a ON a.id = e.account_id
                    WHERE t.sync_zone = ?1
                    GROUP BY t.id HAVING SUM(a.sync_zone <> ?2) = 0`,
                    [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
                ),
                rename: (transactionId: number, from: string, to: string) =>
                    Db.mutation(
                        { type: 'update', tables: ['transactions', 'transaction_rejected_groups'] },
                        Effect.andThen(
                            Db.query(db => db.$client.unsafe(`UPDATE transactions SET sync_id = ? WHERE id = ?`, [to, transactionId])),
                            Db.query(db =>
                                db.$client.unsafe(
                                    `UPDATE OR IGNORE transaction_rejected_groups AS rejected_group
                                    SET member_sync_ids = ${buildRemappedMembersSql('member_sync_ids', renamedMemberSql)},
                                        transfer_member_sync_ids = ${buildRemappedMembersSql('transfer_member_sync_ids', renamedMemberSql)}
                                    WHERE EXISTS (SELECT 1 FROM json_each(rejected_group.member_sync_ids) WHERE value = ?1)
                                        AND (SELECT sync_zone FROM transactions WHERE id = rejected_group.transaction_id) = ?3`,
                                    [from, to, PERSONAL_SYNC_ZONE]
                                )
                            )
                        )
                    ),
                findReferences: (transactionId: number, syncId: string) =>
                    Db.unsafeRead<HouseholdTransactionReferenceInterface>(
                        `SELECT '${SyncRecordTypeEnum.DEBT_EVENT}' AS recordType, sync_zone AS syncZone, sync_id AS syncId, 'transaction_id' AS columnName
                            FROM debt_events WHERE transaction_id = ?1
                        UNION SELECT '${SyncRecordTypeEnum.TRANSACTION}', sync_zone, sync_id, 'consolidation_parent_transaction_id'
                            FROM transactions WHERE consolidation_parent_transaction_id = ?1
                        UNION SELECT '${SyncRecordTypeEnum.TRANSACTION}', t.sync_zone, t.sync_id, 'transaction_entries'
                            FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id WHERE e.original_transaction_id = ?1
                        UNION SELECT '${SyncRecordTypeEnum.TRANSACTION}', t.sync_zone, t.sync_id, 'transaction_rejected_groups'
                            FROM transactions t INNER JOIN transaction_rejected_groups g ON g.transaction_id = t.id
                            INNER JOIN json_each(g.member_sync_ids) member WHERE member.value = ?2`,
                        [transactionId, syncId]
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(HouseholdTakenTransactionRepository, HouseholdTakenTransactionRepository.make);
}
