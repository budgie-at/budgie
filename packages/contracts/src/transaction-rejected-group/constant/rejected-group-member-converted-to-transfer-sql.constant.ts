import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';

export const REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL = `EXISTS (SELECT 1 FROM json_each(rejected_group.member_sync_ids) converted_member CROSS JOIN transactions converted_tx ON converted_tx.sync_id = converted_member.value AND converted_tx.deleted_at IS NULL WHERE converted_tx.type = '${TransactionTypeEnum.TRANSFER}' AND converted_member.value NOT IN (SELECT transfer_member.value FROM json_each(rejected_group.transfer_member_sync_ids) transfer_member))`;
