export const SYNC_CHILD_NATURAL_KEYS: Readonly<Record<string, readonly string[]>> = {
    transaction_tags: ['tagId'],
    transaction_rejected_pairs: ['firstSyncId', 'secondSyncId'],
    budget_category_limits: ['categoryId'],
    transaction_entries: ['accountId', 'type', 'amount', 'kind', 'categorySource']
};
