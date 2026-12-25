import { REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL } from '../constant/rejected-group-member-converted-to-transfer-sql.constant';

import { buildConsolidationMemberSyncIdsSql } from './build-consolidation-member-sync-ids-sql.util';

export const buildNotSeparatedFromMembersSql = (transactionIdSql: string, rootIdSql: string): string => `NOT EXISTS (
        SELECT 1
        FROM transaction_rejected_groups rejected_group
        WHERE EXISTS (
                SELECT 1
                FROM json_each(rejected_group.member_sync_ids) rejected_member
                WHERE rejected_member.value = (
                    SELECT separated_tx.sync_id FROM transactions separated_tx WHERE separated_tx.id = ${transactionIdSql}
                )
            )
            AND EXISTS (
                SELECT 1
                FROM json_each(rejected_group.member_sync_ids) rejected_member
                WHERE rejected_member.value IN (${buildConsolidationMemberSyncIdsSql([rootIdSql])})
            )
            AND NOT ${REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL}
    )`;
