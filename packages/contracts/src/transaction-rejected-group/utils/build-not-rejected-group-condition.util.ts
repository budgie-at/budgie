import { sql } from 'drizzle-orm';

import { REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL } from '../constant/rejected-group-member-converted-to-transfer-sql.constant';

import type { SQLWrapper } from 'drizzle-orm';

export const buildNotRejectedGroupCondition = (memberSyncIds: SQLWrapper) =>
    sql`NOT EXISTS (SELECT 1 FROM transaction_rejected_groups rejected_group WHERE json_array_length(rejected_group.member_sync_ids) > 1 AND rejected_group.transaction_id IN (SELECT rejected_owner.id FROM transactions rejected_owner WHERE rejected_owner.sync_id IN (${memberSyncIds})) AND NOT EXISTS (SELECT 1 FROM json_each(rejected_group.member_sync_ids) rejected_member WHERE (rejected_member.value IN (${memberSyncIds})) IS NOT 1) AND NOT ${sql.raw(REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL)})`;
