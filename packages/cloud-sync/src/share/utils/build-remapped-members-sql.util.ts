export const buildRemappedMembersSql = (column: 'member_sync_ids' | 'transfer_member_sync_ids', memberSql: string): string => `(
    SELECT json_group_array(value) FROM (
        SELECT ${memberSql} AS value FROM json_each(rejected_group.${column}) member ORDER BY value
    )
)`;
