export const buildConsolidationDescendantIdsSql = (rootIdSql: string): string =>
    `(WITH RECURSIVE descendants(id) AS (SELECT ${rootIdSql} UNION SELECT child.id FROM transactions child INNER JOIN descendants parent ON child.consolidation_parent_transaction_id = parent.id) SELECT id FROM descendants)`;
