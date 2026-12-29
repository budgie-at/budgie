import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { openOwnFamily } from '../../harness/cloud/own-devices';
import { OWN_ITEMS } from '../../harness/cloud/own-items';
import { deliver, splitByAccount } from '../../harness/cloud/own-steps';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const idOf = (table: string, syncId: string) => `(SELECT id FROM ${table} WHERE sync_id = '${syncId}')`;
const ADD_CATEGORY = `INSERT INTO categories (title, title_search, icon, parent_id, sync_id, sync_zone) SELECT 'Mine', 'mine', icon, id, 'category', 'personal'
    FROM categories ORDER BY id LIMIT 1`;
const ADD_TAG = `INSERT INTO tags (title, title_search, sync_id, sync_zone) VALUES ('Trip', 'trip', 'tag', 'personal')`;
const ADD_SERIES = `INSERT INTO recurring_series (merchant_key, kind, period_days, amount, status, user_state, title, category_id, last_seen_at, account_id,
    sync_id, sync_zone) SELECT 'rent', 'EXPENSE', 30, 5, 'ACTIVE', 'CONFIRMED', 'Rent', ${idOf('categories', 'category')}, 1, MIN(id), 'series', 'personal' FROM accounts`;
const ADD_BUDGET = `INSERT INTO budgets (name, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, tag_id, instrument_id, sync_id, sync_zone)
    SELECT 'Home', 'MONTHLY', 1, 0, 100, 10, ${idOf('tags', 'tag')}, MIN(id), 'budget', 'personal' FROM instruments`;
const ADD_FUND = `INSERT INTO budget_sinking_funds (budget_id, name, category_id, target_amount, due_at, recurring_series_id, sync_id, sync_zone)
    VALUES (${idOf('budgets', 'budget')}, 'Car', ${idOf('categories', 'category')}, 50, 9, ${idOf('recurring_series', 'series')}, 'fund', 'personal')`;
const ADD_RULE = `INSERT INTO rules (sync_id, sync_zone) VALUES ('rule', 'personal')`;
const ADD_CONDITION = `INSERT INTO rule_conditions (rule_id, field, operator, value, sync_id, sync_zone)
    VALUES (${idOf('rules', 'rule')}, 'TITLE', 'CONTAINS', 'shop', 'condition', 'personal')`;
const ADD_BANK = `INSERT INTO bank_integrations (provider, token, label, sync_id, sync_zone) VALUES ('MONOBANK', 'secret-token', 'Mono', 'bank', 'personal')`;
const addLimit = (syncId: string, categoryId: number, amount: number, isByHand = true) =>
    `INSERT INTO budget_category_limits (budget_id, category_id, limit_amount, user_edited_at, sync_id, sync_zone)
    VALUES (${idOf('budgets', 'budget')}, ${categoryId}, ${amount}, ${isByHand ? 7 : 'NULL'}, '${syncId}', 'personal')`;
const addAction = (syncId: string, type: string, column: string, value: string) =>
    `INSERT INTO rule_actions (rule_id, type, ${column}, sync_id, sync_zone) VALUES (${idOf('rules', 'rule')}, '${type}', ${value}, '${syncId}', 'personal')`;
const addDebt = (syncId: string, amount: number) =>
    `INSERT INTO debt_events (debt_account_id, transaction_id, transaction_entry_id, direction, source, amount, sync_id, sync_zone)
    SELECT account_id, transaction_id, id, 'OPEN', 'TRANSFER', ${amount}, '${syncId}', 'personal' FROM transaction_entries
    WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`;

const runAll = (device: OwnDevice, statements: readonly string[]) =>
    Effect.forEach(statements, text => device.run(text), { discard: true });

const addEverything = (device: OwnDevice) =>
    runAll(device, [
        ADD_CATEGORY,
        ADD_TAG,
        ADD_SERIES,
        ADD_BUDGET,
        ADD_FUND,
        addLimit('limit', 1, 20),
        ADD_RULE,
        ADD_CONDITION,
        addAction('action-category', 'SET_CATEGORY', 'category_id', idOf('categories', 'category')),
        addAction('action-tag', 'ADD_TAG', 'tag_id', idOf('tags', 'tag')),
        addDebt('debt', 10),
        ADD_BANK
    ]);

const expectSameItems = Effect.fnUntraced(function* (phone: OwnDevice, tablet: OwnDevice) {
    expect(yield* tablet.column(OWN_ITEMS)).toEqual(yield* phone.column(OWN_ITEMS));

    for (const device of [phone, tablet]) {
        yield* device.expectCount('sync_pending', 0);
        yield* device.expectCount(`sync_record WHERE sync_zone = 'WAITING'`, 0);
        yield* device.expectCount(`sync_outbox WHERE sync_zone = 'personal'`, 0);
    }
});

it.effect('everything a phone knows arrives on the other one, except the key of the bank', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount(`budget_sinking_funds WHERE recurring_series_id IS NOT NULL`, 1);
        yield* tablet.expectCount(`debt_events WHERE transaction_entry_id IS NOT NULL`, 1);
        yield* tablet.expectCount(`bank_integrations WHERE token = 'secret-token'`, 0);
        expect(JSON.stringify([...phone.zone.records.values()])).not.toContain('secret-token');
        yield* tablet.run(`UPDATE bank_integrations SET token = 'tablet-token', label = 'Card'`);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount(`bank_integrations WHERE token = 'secret-token' AND label = 'Card'`, 1);
        yield* tablet.expectCount(`bank_integrations WHERE token = 'tablet-token'`, 1);
    })
);

it.effect('limits of a budget changed on two phones all hold, and one category has one limit', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* settle;
        yield* phone.run(addLimit('limit-phone', 2, 30));
        yield* phone.run(addLimit('same-phone', 3, 40));
        yield* TestClock.adjust(1000);
        yield* tablet.run(`UPDATE budget_category_limits SET limit_amount = 25 WHERE sync_id = 'limit'`);
        yield* tablet.run(addLimit('same-tablet', 3, 50));
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount('budget_category_limits WHERE category_id = 1 AND limit_amount = 25', 1);
        yield* phone.expectCount('budget_category_limits WHERE category_id = 2 AND limit_amount = 30', 1);
        yield* phone.expectCount('budget_category_limits WHERE category_id = 3', 1);
        yield* tablet.run(`DELETE FROM budget_category_limits WHERE category_id = 2`);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount('budget_category_limits', 2);
    })
);

it.effect('a limit set by hand is not replaced by a later automatic one', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* phone.run(addLimit('tuned', 4, 40, false));
        yield* settle;
        yield* phone.run(`UPDATE budget_category_limits SET limit_amount = 41, user_edited_at = 8 WHERE sync_id = 'tuned'`);
        yield* phone.provide(phone.own.absorb());
        yield* TestClock.adjust(5000);
        yield* tablet.run(`UPDATE budget_category_limits SET limit_amount = 42 WHERE sync_id = 'tuned'`);
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount('budget_category_limits WHERE limit_amount = 41', 1);
    })
);

it.effect('two phones that note the same payment as a debt end with one debt', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(addDebt('debt-phone', 10));
        yield* tablet.run(addDebt('debt-tablet', 11));
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount('debt_events WHERE deleted_at IS NULL', 1);
        yield* phone.remove('tx-expense', 'hard');
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount('debt_events WHERE deleted_at IS NULL', 0);
    })
);

it.effect('a debt noted on one phone goes away with the payment the other phone deleted meanwhile', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.remove('tx-expense', 'hard');
        yield* TestClock.adjust(1000);
        yield* tablet.run(addDebt('debt', 10));
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);

        for (const device of [phone, tablet]) {
            yield* device.expectCount('debt_events WHERE deleted_at IS NULL', 0);
        }
    })
);

for (const how of ['archived', 'deleted for good']) {
    it.effect(`a category, a tag and a budget that are ${how} are gone on both phones`, () =>
        Effect.gen(function* () {
            const { phone, tablet, settle } = yield* openOwnFamily;

            yield* addEverything(phone);
            yield* settle;
            yield* runAll(
                tablet,
                [
                    ['categories', 'category'],
                    ['tags', 'tag'],
                    ['budgets', 'budget'],
                    ['rules', 'rule'],
                    ['recurring_series', 'series']
                ].map(([table, syncId]) =>
                    how === 'archived'
                        ? `UPDATE ${table} SET deleted_at = 5 WHERE sync_id = '${syncId}'`
                        : `DELETE FROM ${table} WHERE sync_id = '${syncId}'`
                )
            );
            yield* phone.run(`UPDATE tags SET title = 'Renamed' WHERE sync_id = 'tag'`);
            yield* settle;
            yield* expectSameItems(phone, tablet);

            for (const table of ['tags', 'budgets', 'rules']) {
                yield* phone.expectCount(`${table} WHERE deleted_at IS NULL AND sync_id IN ('tag', 'budget', 'rule')`, 0);
            }
        })
    );
}

it.effect('a rule whose account has not arrived waits for it', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* phone.run(ADD_RULE);
        yield* phone.run(addAction('action', 'CONVERT_TO_TRANSFER', 'account_id', `(SELECT id FROM accounts WHERE external_id = 'late')`));
        yield* phone.publish();

        const { accounts, others } = splitByAccount(phone, tablet);

        yield* deliver(tablet, others);
        yield* tablet.expectCount('sync_pending', 1);
        yield* deliver(tablet, accounts);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount('rule_actions WHERE account_id IS NOT NULL', 1);
    })
);
