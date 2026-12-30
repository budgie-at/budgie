export const SYNC_CHILD_NATURAL_KEYS: Readonly<Record<string, readonly string[]>> = {
    transaction_tags: ['tagId'],
    transaction_rejected_groups: ['memberSyncIds'],
    budget_category_limits: ['categoryId'],
    rule_actions: ['type', 'tagId'],
    transaction_entries: ['accountId', 'type', 'amount', 'kind', 'categorySource']
};
