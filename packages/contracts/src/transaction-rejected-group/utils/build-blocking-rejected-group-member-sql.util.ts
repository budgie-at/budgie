import { REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL } from '../constant/rejected-group-member-converted-to-transfer-sql.constant';

export const buildBlockingRejectedGroupMemberSql = (transactionIdSql: string): string =>
    `EXISTS (SELECT 1 FROM transaction_rejected_groups rejected_group WHERE rejected_group.transaction_id = ${transactionIdSql} AND json_array_length(rejected_group.member_sync_ids) > 1 AND NOT ${REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL})`;
