import * as Effect from 'effect/Effect';

import type { OwnTurnInterface } from './own-program-actions';

export const OWN_ITEMS = `SELECT json_array('category', c.sync_id, c.title, c.title_search, p.sync_id, c.deleted_at IS NULL) AS value FROM categories c
        LEFT JOIN categories p ON p.id = c.parent_id
    UNION ALL SELECT json_array('tag', sync_id, title, title_search, deleted_at IS NULL) FROM tags
    UNION ALL SELECT json_array('budget', b.sync_id, b.name, b.overall_limit, t.sync_id, b.deleted_at IS NULL) FROM budgets b
        LEFT JOIN tags t ON t.id = b.tag_id
    UNION ALL SELECT json_array('limit', b.sync_id, c.sync_id, l.limit_amount) FROM budget_category_limits l
        INNER JOIN budgets b ON b.id = l.budget_id INNER JOIN categories c ON c.id = l.category_id WHERE l.deleted_at IS NULL
    UNION ALL SELECT json_array('fund', b.sync_id, f.name, c.sync_id, r.sync_id) FROM budget_sinking_funds f
        INNER JOIN budgets b ON b.id = f.budget_id INNER JOIN categories c ON c.id = f.category_id
        LEFT JOIN recurring_series r ON r.id = f.recurring_series_id
    UNION ALL SELECT json_array('series', r.sync_id, r.title, r.amount, a.sync_id) FROM recurring_series r LEFT JOIN accounts a ON a.id = r.account_id
    UNION ALL SELECT json_array('rule', sync_id, enabled, deleted_at IS NULL) FROM rules
    UNION ALL SELECT json_array('condition', r.sync_id, x.field, x.value) FROM rule_conditions x INNER JOIN rules r ON r.id = x.rule_id
    UNION ALL SELECT json_array('action', r.sync_id, x.type, c.sync_id, t.sync_id, a.sync_id) FROM rule_actions x INNER JOIN rules r ON r.id = x.rule_id
        LEFT JOIN categories c ON c.id = x.category_id LEFT JOIN tags t ON t.id = x.tag_id LEFT JOIN accounts a ON a.id = x.account_id
    UNION ALL SELECT json_array('debt', d.sync_id, a.sync_id, t.sync_id, e.sync_id, d.amount) FROM debt_events d
        INNER JOIN accounts a ON a.id = d.debt_account_id LEFT JOIN transactions t ON t.id = d.transaction_id
        LEFT JOIN transaction_entries e ON e.id = d.transaction_entry_id WHERE d.deleted_at IS NULL
    UNION ALL SELECT json_array('bank', sync_id, provider, label) FROM bank_integrations
    ORDER BY 1`;

const insertUnlessKnown = (table: string, columns: string, values: string) =>
    `INSERT INTO ${table} (${columns}, sync_id, sync_zone) SELECT ${values}, ?1, 'personal' WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE sync_id = ?1)`;

const runItem = Effect.fnUntraced(function* (turn: OwnTurnInterface, kind: string, statements: readonly string[]) {
    const name = `${kind}-${Math.floor(turn.program.random() * 3)}`;
    const unique = `${turn.device.name}-${turn.step}`;

    for (const statement of statements) {
        yield* turn.device.database.$client.unsafe(statement, statement.includes('?2') ? [name, unique] : [name]);
    }

    return [name, statements.at(-1)?.slice(0, 60)];
});

const labelAction = (table: 'categories' | 'tags') => (turn: OwnTurnInterface) => {
    const chance = turn.program.random();
    const add =
        table === 'tags' ? insertUnlessKnown('tags', 'title', `'new'`) : insertUnlessKnown('categories', 'title, icon', `'new', 'Wallet'`);
    const change = `UPDATE ${table} SET title = ?2, title_search = lower(?2), deleted_at = NULL WHERE sync_id = ?1`;
    const archive = `UPDATE ${table} SET deleted_at = 5 WHERE sync_id = ?1`;
    const remove = `DELETE FROM ${table} WHERE sync_id = ?1`;

    return runItem(turn, table, chance < 0.6 ? [add, change] : [chance < 0.8 ? archive : remove]);
};

const limitAction = (turn: OwnTurnInterface) => {
    const { random } = turn.program;
    const categoryId = 1 + Math.floor(random() * 3);
    const budget = insertUnlessKnown(
        'budgets',
        'name, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, instrument_id',
        `'new', 'MONTHLY', 1, 0, 100, 10, (SELECT MIN(id) FROM instruments)`
    );
    const place = `budget_id = (SELECT id FROM budgets WHERE sync_id = ?1) AND category_id = ${categoryId}`;

    return runItem(turn, 'budgets', [
        budget,
        `DELETE FROM budget_category_limits WHERE ${place}`,
        ...(random() < 0.7
            ? [
                  `INSERT INTO budget_category_limits (budget_id, category_id, limit_amount, user_edited_at, sync_id, sync_zone)
                  SELECT id, ${categoryId}, ${turn.step + 1}, ${random() < 0.5 ? 7 : 'NULL'}, ?2, 'personal' FROM budgets WHERE sync_id = ?1`
              ]
            : [`UPDATE budgets SET overall_limit = ${turn.step} WHERE sync_id = ?1`])
    ]);
};

const ruleAction = (turn: OwnTurnInterface) =>
    runItem(
        turn,
        'rules',
        turn.program.random() < 0.2
            ? [`DELETE FROM rules WHERE sync_id = ?1`]
            : [
                  insertUnlessKnown('rules', 'enabled', '1'),
                  `DELETE FROM rule_actions WHERE rule_id = (SELECT id FROM rules WHERE sync_id = ?1)`,
                  `INSERT INTO rule_actions (rule_id, type, tag_id, sync_id, sync_zone) SELECT r.id, 'ADD_TAG', t.id, ?2, 'personal'
                  FROM rules r INNER JOIN tags t ON t.sync_id = replace(r.sync_id, 'rules', 'tags') WHERE r.sync_id = ?1`
              ]
    );

const debtAction = (turn: OwnTurnInterface) =>
    runItem(turn, 'debts', [
        `UPDATE debt_events SET amount = ${turn.step + 1} WHERE deleted_at IS NULL AND transaction_id = ${turn.payment?.id ?? 0} AND ?1 IS NOT NULL`,
        `INSERT INTO debt_events (debt_account_id, transaction_id, transaction_entry_id, direction, source, amount, sync_id, sync_zone)
        SELECT account_id, transaction_id, id, 'OPEN', 'TRANSFER', ${turn.step + 1}, ?2, 'personal' FROM transaction_entries
        WHERE transaction_id = ${turn.payment?.id ?? 0} AND original_transaction_id IS NULL AND ?1 IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM debt_events WHERE transaction_id = ${turn.payment?.id ?? 0} AND deleted_at IS NULL) LIMIT 1`
    ]);

export const OWN_ITEM_ACTIONS = {
    label: labelAction('categories'),
    tag: labelAction('tags'),
    limit: limitAction,
    rule: ruleAction,
    debt: debtAction
};
