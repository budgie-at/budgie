export const buildHasMergedMemberSql = (canonicalIdSql: string, memberConditionSql: string): string => `EXISTS (
                        WITH RECURSIVE merged_members(id) AS (
                            SELECT id FROM transactions WHERE consolidation_parent_transaction_id = ${canonicalIdSql} AND deleted_at IS NULL
                            UNION
                            SELECT nested.id
                            FROM merged_members
                            INNER JOIN transactions nested ON nested.consolidation_parent_transaction_id = merged_members.id AND nested.deleted_at IS NULL
                        )
                        SELECT 1
                        FROM merged_members
                        INNER JOIN transactions member ON member.id = merged_members.id
                        WHERE ${memberConditionSql}
                    )`;
