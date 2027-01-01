import { AccountRepository, CategoryRepository, TagRepository } from '@budgie/contracts';
import { AccountArchiveService, CategoryService } from '@budgie/ledger';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { openOwnFamily } from '../../harness/cloud/own-devices';
import { OWN_ITEMS } from '../../harness/cloud/own-items';
import { deliver, splitByAccount, unseenBy } from '../../harness/cloud/own-steps';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const idOf = (table: string, syncId: string) => `(SELECT id FROM ${table} WHERE sync_id = '${syncId}')`;
const ADD_CATEGORY = `INSERT INTO categories (title, title_search, icon, parent_id, sync_id, sync_zone) SELECT 'Mine', 'mine', icon, id, 'my-category', 'personal'
    FROM categories ORDER BY id LIMIT 1`;
const ADD_TAG = `INSERT INTO tags (title, title_search, sync_id, sync_zone) VALUES ('Trip', 'trip', 'my-tag', 'personal')`;
const ADD_SERIES = `INSERT INTO recurring_series (merchant_key, kind, period_days, amount, status, user_state, title, category_id, last_seen_at, account_id,
    sync_id, sync_zone) SELECT 'rent', 'EXPENSE', 30, 5, 'ACTIVE', 'CONFIRMED', 'Rent', ${idOf('categories', 'my-category')}, 1, MIN(id), 'series', 'personal' FROM accounts`;
const ADD_BUDGET = `INSERT INTO budgets (name, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, tag_id, instrument_id, sync_id, sync_zone)
    SELECT 'Home', 'MONTHLY', 1, 0, 100, 10, ${idOf('tags', 'my-tag')}, MIN(id), 'budget', 'personal' FROM instruments`;
const ADD_FUND = `INSERT INTO budget_sinking_funds (budget_id, name, category_id, target_amount, due_at, recurring_series_id, sync_id, sync_zone)
    VALUES (${idOf('budgets', 'budget')}, 'Car', ${idOf('categories', 'my-category')}, 50, 9, ${idOf('recurring_series', 'series')}, 'fund', 'personal')`;
const ADD_RULE = `INSERT INTO rules (sync_id, sync_zone) VALUES ('rule', 'personal')`;
const ADD_CONDITION = `INSERT INTO rule_conditions (rule_id, field, operator, value, sync_id, sync_zone)
    VALUES (${idOf('rules', 'rule')}, 'TITLE', 'CONTAINS', 'shop', 'condition', 'personal')`;
const ADD_BANK = `INSERT INTO bank_integrations (provider, token, label, sync_id, sync_zone) VALUES ('MONOBANK', 'secret-token', 'Mono', 'bank', 'personal')`;
const addLimit = (syncId: string, categoryId: number, amount: number, isByHand = true) =>
    `INSERT INTO budget_category_limits (budget_id, category_id, limit_amount, user_edited_at, sync_id, sync_zone)
    VALUES (${idOf('budgets', 'budget')}, ${categoryId}, ${amount}, ${isByHand ? 7 : 'NULL'}, '${syncId}', 'personal')`;
const addAction = (syncId: string, type: string, column: string, value: string) =>
    `INSERT INTO rule_actions (rule_id, type, ${column}, sync_id, sync_zone) VALUES (${idOf('rules', 'rule')}, '${type}', ${value}, '${syncId}', 'personal')`;
const LIMIT_CHANGE = `INSERT INTO budget_limit_changes (budget_id, previous_amount, new_amount, reason, periods_observed, period_start, sync_id, sync_zone)
    VALUES (${idOf('budgets', 'budget')}, 10, 12, 'UNDER_SPENT', 3, 1, 'limit-change', 'personal')`;
const addDebt = (syncId: string, amount: number) =>
    `INSERT INTO debt_events (debt_account_id, transaction_id, transaction_entry_id, direction, source, amount, sync_id, sync_zone)
    SELECT account_id, transaction_id, id, 'OPEN', 'TRANSFER', ${amount}, '${syncId}', 'personal' FROM transaction_entries
    WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`;

const readZone = ({ zone }: OwnDevice) => JSON.stringify([...zone.records.values()]);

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
        addAction('action-category', 'SET_CATEGORY', 'category_id', idOf('categories', 'my-category')),
        addAction('action-tag', 'ADD_TAG', 'tag_id', idOf('tags', 'my-tag')),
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

const bringRuleBeforeCategory = Effect.fnUntraced(function* (phone: OwnDevice, tablet: OwnDevice) {
    yield* runAll(phone, [
        ADD_CATEGORY,
        ADD_RULE,
        ADD_CONDITION,
        addAction('action', 'SET_CATEGORY', 'category_id', idOf('categories', 'my-category'))
    ]);
    yield* phone.publish();
    yield* deliver(
        tablet,
        unseenBy(phone, tablet).filter(({ recordType }) => recordType !== 'Category')
    );
});

const tuneAfterChoice = Effect.fnUntraced(function* <A, E, R>(
    phone: OwnDevice,
    tablet: OwnDevice,
    settle: Effect.Effect<A, E, R>,
    choice: string
) {
    yield* addEverything(phone);
    yield* phone.run(addLimit('tuned', 4, 40, false));
    yield* settle;
    yield* phone.run(choice);
    yield* phone.provide(phone.own.absorb());
    yield* TestClock.adjust(5000);
    yield* tablet.run(`UPDATE budget_category_limits SET limit_amount = 42 WHERE sync_id = 'tuned'`);
    yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
    yield* settle;
    yield* expectSameItems(phone, tablet);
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
        expect(readZone(phone)).not.toContain('secret-token');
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

it.effect('a limit that is removed and set again holds on both phones', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* settle;
        yield* phone.run(`UPDATE budget_category_limits SET deleted_at = 5 WHERE sync_id = 'limit'`);
        yield* phone.run(addLimit('a-new-limit', 1, 100));
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount('budget_category_limits WHERE deleted_at IS NULL AND limit_amount = 100', 1);
        yield* tablet.expectCount('budget_category_limits WHERE deleted_at IS NULL AND limit_amount = 100', 1);
    })
);

it.effect('a limit set by hand is not replaced by a later automatic one', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tuneAfterChoice(
            phone,
            tablet,
            settle,
            `UPDATE budget_category_limits SET limit_amount = 41, user_edited_at = 8 WHERE sync_id = 'tuned'`
        );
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
                    ['categories', 'my-category'],
                    ['tags', 'my-tag'],
                    ['budgets', 'budget'],
                    ['rules', 'rule'],
                    ['recurring_series', 'series']
                ].map(([table, syncId]) =>
                    how === 'archived'
                        ? `UPDATE ${table} SET deleted_at = 5 WHERE sync_id = '${syncId}'`
                        : `DELETE FROM ${table} WHERE sync_id = '${syncId}'`
                )
            );
            yield* phone.run(`UPDATE tags SET title = 'Renamed' WHERE sync_id = 'my-tag'`);
            yield* settle;
            yield* expectSameItems(phone, tablet);

            for (const table of ['tags', 'budgets', 'rules']) {
                yield* phone.expectCount(`${table} WHERE deleted_at IS NULL AND sync_id IN ('my-tag', 'budget', 'rule')`, 0);
            }
        })
    );
}

it.effect('the family sees the categories and tags of payments it sees, and only those', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, hidden, settle, everything } = yield* openOwnFamily;
        const labels = `SELECT json_array(sync_id, title) AS value FROM categories WHERE sync_zone = 'a'
            UNION ALL SELECT json_array(sync_id, title) FROM tags WHERE sync_zone = 'a' ORDER BY 1`;
        const seen = `SELECT json_array(c.title, p.title, g.title) AS value FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id
            LEFT JOIN categories c ON c.id = e.category_id LEFT JOIN categories p ON p.id = c.parent_id
            LEFT JOIN transaction_tags l ON l.transaction_id = t.id LEFT JOIN tags g ON g.id = l.tag_id WHERE t.sync_zone = 'a'`;

        yield* addEverything(phone);
        yield* phone.run(`INSERT INTO categories (title, icon, sync_id, sync_zone) VALUES ('Private', 'Wallet', 'private', 'personal')`);
        yield* phone.run(`INSERT INTO categories (title, icon, sync_id, sync_zone) VALUES ('Parent', 'Wallet', 'my-parent', 'personal')`);
        yield* phone.run(`UPDATE categories SET parent_id = ${idOf('categories', 'my-parent')} WHERE sync_id = 'my-category'`);
        yield* phone.run(`UPDATE transaction_entries SET category_id = ${idOf('categories', 'my-category')}
            WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`);
        yield* phone.run(`INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, source, sync_id, sync_zone)
            SELECT id, ${idOf('tags', 'my-tag')}, 0, 'USER', 'line', 'personal' FROM transactions WHERE external_id = 'tx-expense'`);
        yield* phone.share(shared);
        yield* settle;
        expect(yield* partner.column(labels)).toEqual(['["my-category","Mine"]', '["my-parent","Parent"]', '["my-tag","Trip"]']);
        expect(yield* partner.column(seen)).toContain('["Mine","Parent","Trip"]');
        expect(everything()).not.toContain('Private');
        yield* phone.run(`UPDATE categories SET title = 'Ours' WHERE sync_id = 'my-category'`);
        yield* phone.run(`DELETE FROM transaction_tags`);
        yield* settle;
        expect(yield* partner.column(labels)).toEqual(['["my-category","Ours"]', '["my-parent","Parent"]']);
        yield* phone.share('budget');
        yield* settle;
        yield* partner.expectCount(`budgets WHERE sync_zone = 'a' AND name = 'Home' AND tag_id IS NOT NULL`, 1);
        yield* partner.expectCount(`budget_sinking_funds WHERE sync_zone = 'a' AND name = 'Car'`, 1);
        yield* partner.expectCount(`recurring_series WHERE sync_zone = 'a'`, 0);
        expect(everything()).not.toContain('Rent');
        yield* phone.share(shared, false);
        yield* phone.share('budget', false);
        yield* phone.share(hidden);
        yield* settle;
        expect(yield* partner.column(labels)).toEqual([]);
        yield* partner.expectCount(`budgets WHERE sync_zone = 'a'`, 0);
        yield* partner.expectCount(`recurring_series WHERE sync_zone = 'a'`, 0);
        yield* partner.expectCount('sync_pending', 0);
    })
);

it.effect('the family sees the debts of a shared account without a payment that is private', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, hidden, settle } = yield* openOwnFamily;

        yield* phone.run(addDebt('debt', 10));
        yield* phone.run(`UPDATE debt_events SET debt_account_id = ${idOf('accounts', hidden)}`);
        yield* phone.share(hidden);
        yield* settle;
        yield* partner.expectCount(`debt_events WHERE sync_zone = 'a' AND transaction_id IS NULL AND amount = 10`, 1);
        yield* phone.share(shared);
        yield* settle;
        yield* partner.expectCount(
            `debt_events WHERE sync_zone = 'a' AND transaction_id IS NOT NULL AND transaction_entry_id IS NOT NULL`,
            1
        );
        yield* phone.remove('tx-expense', 'hard');
        yield* settle;
        yield* partner.expectCount(`debt_events WHERE sync_zone = 'a'`, 0);
    })
);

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

it.effect('the archive shows my archived accounts, not those deleted for good and not those of the family', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, hidden, settle } = yield* openOwnFamily;
        const listArchive = (device: OwnDevice) =>
            device.onServices(
                Effect.flatMap(AccountRepository, repository => repository.getAllArchived).pipe(Effect.provide(AccountRepository.layer))
            );
        const archive = (accountSyncId: string) => phone.run(`UPDATE accounts SET deleted_at = 5 WHERE sync_id = '${accountSyncId}'`);

        yield* phone.share(shared);
        yield* settle;
        yield* archive(shared);
        yield* archive(hidden);
        yield* settle;

        for (const device of [phone, tablet]) {
            expect(new Set((yield* listArchive(device)).map(({ syncId }) => syncId))).toEqual(new Set([shared, hidden]));
        }

        expect(yield* listArchive(partner)).toEqual([]);
        yield* phone.onServices(
            Effect.gen(function* () {
                const [account] = yield* phone.column<number>(`SELECT id AS value FROM accounts WHERE sync_id = '${hidden}'`);

                yield* (yield* AccountArchiveService).deleteById(account);
            })
        );
        yield* settle;

        for (const device of [phone, tablet]) {
            expect((yield* listArchive(device)).map(({ syncId }) => syncId)).toEqual([shared]);
        }
    })
);

it.effect('the family never learns the new name of a tag whose last shared payment became private', () =>
    Effect.gen(function* () {
        const { phone, shared, settle, published } = yield* openOwnFamily;

        yield* phone.run(ADD_TAG);
        yield* phone.run(`INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, source, sync_id, sync_zone)
            SELECT id, ${idOf('tags', 'my-tag')}, 0, 'USER', 'line', 'personal' FROM transactions WHERE external_id = 'tx-expense'`);
        yield* phone.share(shared);
        yield* settle;
        expect(published()).toContain('Trip');
        yield* phone.share(shared, false);
        yield* phone.run(`UPDATE tags SET title = 'Secret' WHERE sync_id = 'my-tag'`);
        yield* settle;
        expect(published()).not.toContain('Secret');
    })
);

it.effect('the family does not see what was removed from a budget before it was shared', () =>
    Effect.gen(function* () {
        const { phone, partner, settle, published } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* phone.run(`UPDATE budget_sinking_funds SET deleted_at = 5`);
        yield* phone.run(`UPDATE budget_category_limits SET deleted_at = 5`);
        yield* phone.run(LIMIT_CHANGE);
        yield* phone.share('budget');
        yield* settle;
        yield* partner.expectCount(`budgets WHERE sync_zone = 'a'`, 1);
        yield* partner.expectCount('budget_category_limits', 0);
        yield* partner.expectCount('budget_limit_changes WHERE category_id IS NULL', 1);
        yield* partner.expectCount('budget_sinking_funds', 0);
        expect(published()).not.toContain('Car');
        expect(published()).not.toContain('Mine');
    })
);

it.effect('a limit follows the last change by hand, and an automatic one only when it knows that change', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const limits = `SELECT json_array(b.other_limit, l.limit_amount) AS value FROM budgets b INNER JOIN budget_category_limits l ON l.budget_id = b.id`;
        const tune = (amount: number) => [
            `UPDATE budgets SET other_limit = ${amount}`,
            `UPDATE budget_category_limits SET limit_amount = ${amount}`
        ];
        const set = (amount: number, seconds: number) => [
            `UPDATE budgets SET other_limit = ${amount}, other_limit_user_edited_at = ${seconds}`,
            `UPDATE budget_category_limits SET limit_amount = ${amount}, user_edited_at = ${seconds}`
        ];

        yield* addEverything(phone);
        yield* runAll(phone, set(10, 5));
        yield* settle;
        yield* runAll(phone, set(150, 8));
        yield* phone.provide(phone.own.absorb());
        yield* TestClock.adjust(5000);
        yield* runAll(tablet, tune(110));
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        expect(yield* tablet.column(limits)).toEqual(['[150,150]']);
        yield* runAll(tablet, tune(120));
        yield* settle;
        yield* expectSameItems(phone, tablet);
        expect(yield* phone.column(limits)).toEqual(['[120,120]']);
    })
);

it.effect('a rule switched off before its category arrives keeps the category', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* bringRuleBeforeCategory(phone, tablet);
        yield* tablet.run('UPDATE rules SET enabled = 0');
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount('rules WHERE enabled = 0', 1);
        yield* tablet.expectCount('rule_actions WHERE category_id IS NOT NULL', 1);
    })
);

it.effect('nothing is left to publish after leaving the family', () =>
    Effect.gen(function* () {
        const { phone, shared, settle } = yield* openOwnFamily;

        yield* phone.run(ADD_TAG);
        yield* phone.share(shared);
        yield* settle;
        yield* phone.run(`UPDATE tags SET title = 'Holiday' WHERE sync_id = 'my-tag'`);
        yield* phone.edit(`UPDATE transactions SET comment = 'Edited' WHERE external_id = 'tx-expense'`);
        yield* phone.publish(2);
        yield* phone.expectCount(`sync_outbox WHERE sync_zone = 'FAMILY'`, 2);
        yield* phone.leave;
        yield* phone.expectCount(`sync_outbox WHERE sync_zone = 'FAMILY'`, 0);
    })
);

it.effect('an automatic limit that was removed does not come back with a later automatic change', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tuneAfterChoice(phone, tablet, settle, `UPDATE budget_category_limits SET deleted_at = 9 WHERE sync_id = 'tuned'`);
        yield* tablet.expectCount(`budget_category_limits WHERE category_id = 4 AND deleted_at IS NULL`, 0);
    })
);

it.effect('a debt of the family stays when only its payment becomes private', () =>
    Effect.gen(function* () {
        const { phone, partner, family, shared, settle } = yield* openOwnFamily;

        yield* phone.run(addDebt('debt', 10));
        yield* phone.share(shared);
        yield* settle;

        const [syncId] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'tx-expense'`);
        const stored = family.records.get(`a/${syncId}`);

        yield* partner.provide(
            partner.copies.receive(
                stored === undefined ? [] : [{ ...stored.record, copy: { ...stored.record.copy, value: null }, tag: 'gone' }],
                []
            )
        );
        yield* partner.expectCount(`transactions WHERE sync_id = '${syncId}'`, 0);
        yield* partner.expectCount(`debt_events WHERE sync_zone = 'a' AND transaction_id IS NULL AND amount = 10`, 1);
    })
);

it.effect('removing all my categories leaves the payments of the family alone', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* partner.run(ADD_CATEGORY);
        yield* partner.run(`UPDATE transaction_entries SET category_id = ${idOf('categories', 'my-category')}`);

        const [lines] = yield* partner.column<number>('SELECT COUNT(*) AS value FROM transaction_entries');

        yield* partner.onServices(
            Effect.flatMap(CategoryRepository, repository => repository.truncateOwnCustom).pipe(Effect.provide(CategoryRepository.layer))
        );
        expect(lines).toBeGreaterThan(0);
        yield* partner.expectCount('transaction_entries', lines);
    })
);

it.effect('a limit set by hand after it was removed on another phone stays', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* settle;
        yield* phone.run(`UPDATE budget_category_limits SET deleted_at = 8`);
        yield* tablet.run(`UPDATE budget_category_limits SET limit_amount = 90, user_edited_at = 9`);
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* TestClock.adjust(60000);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount('budget_category_limits WHERE limit_amount = 90 AND deleted_at IS NULL', 1);
    })
);

it.effect('a rule whose words change before its category arrives keeps the category', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* bringRuleBeforeCategory(phone, tablet);
        yield* tablet.run(`UPDATE rule_conditions SET value = 'market'`);
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* phone.expectCount(`rule_conditions WHERE value = 'market'`, 1);
        yield* tablet.expectCount('rule_actions WHERE category_id IS NOT NULL', 1);
    })
);

it.effect('my other phone never publishes the new name of a tag before the payment that lost it', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, settle, published } = yield* openOwnFamily;

        yield* phone.run(ADD_TAG.replace('my-tag', '0-tag'));
        yield* phone.run(`INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, source, sync_id, sync_zone)
            SELECT id, ${idOf('tags', '0-tag')}, 0, 'USER', 'line', 'personal' FROM transactions WHERE external_id = 'tx-expense'`);
        yield* phone.share(shared);
        yield* settle;
        expect(published()).toContain('Trip');
        yield* phone.run('DELETE FROM transaction_tags');
        yield* phone.run(`UPDATE tags SET title = 'Secret' WHERE sync_id = '0-tag'`);
        yield* phone.publish(1);
        yield* tablet.sync;
        expect(published()).not.toContain('Secret');
        yield* settle;
        expect(published()).not.toContain('Secret');
        yield* tablet.expectCount(`tags WHERE title = 'Secret'`, 1);
    })
);

it.effect('my other phone never publishes the new name of a tag whose removal still waits, also when nothing was published yet', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, settle, published } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.run(ADD_TAG.replace('my-tag', '0-tag'));
        yield* phone.run(`INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, source, sync_id, sync_zone)
            SELECT id, ${idOf('tags', '0-tag')}, 0, 'USER', 'line', 'personal' FROM transactions WHERE external_id = 'tx-expense'`);
        yield* phone.publish(2);
        yield* phone.run('DELETE FROM transaction_tags');
        yield* phone.run(`UPDATE tags SET title = 'Secret' WHERE sync_id = '0-tag'`);
        yield* phone.publish(1);
        yield* tablet.sync;
        yield* settle;
        expect(published()).not.toContain('Secret');
        yield* tablet.expectCount(`tags WHERE title = 'Secret'`, 1);
        yield* partner.expectCount('tags', 0);
    })
);

it.effect('a rollover chosen by hand is not undone by a later automatic limit', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* addEverything(phone);
        yield* settle;
        yield* phone.run(`UPDATE budget_category_limits SET rollover_mode = 'SURPLUS'`);
        yield* tablet.run('UPDATE budget_category_limits SET limit_amount = 25');
        yield* phone.publish();
        yield* TestClock.adjust(60000);
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount(`budget_category_limits WHERE rollover_mode = 'SURPLUS'`, 1);
    })
);

it.effect('an account archived on one phone is no longer the default of the other one', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, hidden, settle } = yield* openOwnFamily;
        const makeDefault = (syncId: string) => tablet.run(`UPDATE settings SET default_account_id = ${idOf('accounts', syncId)}`);
        const archive = (syncId: string) => phone.run(`UPDATE accounts SET deleted_at = 5 WHERE sync_id = '${syncId}'`);

        yield* makeDefault(hidden);
        yield* archive(shared);
        yield* settle;
        yield* tablet.expectCount('settings WHERE default_account_id IS NULL', 0);
        yield* archive(hidden);
        yield* settle;
        yield* tablet.expectCount('settings WHERE default_account_id IS NULL', 1);
    })
);

it.effect('a limit set again at once, or on a phone whose clock is behind, stays', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const live = (amount: number) => `budget_category_limits WHERE limit_amount = ${amount} AND deleted_at IS NULL`;

        yield* addEverything(phone);
        yield* settle;
        yield* phone.run('DELETE FROM budget_category_limits');
        yield* settle;
        yield* phone.run(addLimit('again', 1, 30));
        yield* settle;
        yield* tablet.expectCount(live(30), 1);
        yield* tablet.run(`UPDATE budget_category_limits SET limit_amount = 40, user_edited_at = 5000`);
        yield* tablet.run(`UPDATE budgets SET other_limit = 40, other_limit_user_edited_at = 5000`);
        yield* settle;
        yield* phone.run(`UPDATE budget_category_limits SET limit_amount = 50, user_edited_at = 4000`);
        yield* phone.run(`UPDATE budgets SET other_limit = 50, other_limit_user_edited_at = 4000`);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount(live(50), 1);
        yield* tablet.expectCount('budgets WHERE other_limit = 50', 1);
        yield* phone.run('UPDATE budget_category_limits SET deleted_at = 4000');
        yield* phone.publish();
        yield* TestClock.adjust(60000);
        yield* tablet.run('UPDATE budget_category_limits SET limit_amount = 55');
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        yield* tablet.expectCount('budget_category_limits WHERE deleted_at IS NULL', 0);
    })
);

it.effect('a category chosen for a rule replaces the one that has not arrived yet', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* runAll(phone, [
            ADD_CATEGORY,
            ADD_TAG,
            ADD_RULE,
            addAction('action', 'SET_CATEGORY', 'category_id', idOf('categories', 'my-category')),
            addAction('action-tag', 'ADD_TAG', 'tag_id', idOf('tags', 'my-tag'))
        ]);
        yield* phone.publish();
        yield* deliver(
            tablet,
            unseenBy(phone, tablet).filter(({ recordType }) => recordType !== 'Category' && recordType !== 'Tag')
        );
        yield* tablet.run(addAction('chosen', 'SET_CATEGORY', 'category_id', '1'));
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        expect(yield* phone.column('SELECT sync_id AS value FROM rule_actions ORDER BY 1')).toEqual(['action-tag', 'chosen']);
    })
);

it.effect('a rule turned into a transfer does not get back the category that has not arrived yet', () =>
    Effect.gen(function* () {
        const { phone, tablet, hidden, settle } = yield* openOwnFamily;

        yield* bringRuleBeforeCategory(phone, tablet);
        yield* tablet.run(addAction('chosen', 'CONVERT_TO_TRANSFER', 'account_id', idOf('accounts', hidden)));
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* settle;
        yield* expectSameItems(phone, tablet);
        expect(yield* phone.column('SELECT sync_id AS value FROM rule_actions')).toEqual(['chosen']);
    })
);

it.effect('an account deleted for good is unknown to the bank and can be added again', () =>
    Effect.gen(function* () {
        const { phone, tablet, hidden, settle } = yield* openOwnFamily;

        yield* phone.run(`UPDATE accounts SET iban = 'IBAN' WHERE sync_id = '${hidden}'`);
        yield* settle;
        yield* phone.run(`DELETE FROM accounts WHERE sync_id = '${hidden}'`);
        yield* settle;

        for (const device of [phone, tablet]) {
            yield* device.expectCount(`accounts WHERE sync_id = '${hidden}' AND (external_id IS NOT NULL OR iban IS NOT NULL)`, 0);
        }
    })
);

it.effect('my other phone never publishes a note that was removed before the account was shared', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, settle, published } = yield* openOwnFamily;

        yield* phone.edit(`UPDATE transactions SET comment = 'Secret' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.edit(`UPDATE transactions SET comment = '' WHERE external_id = 'tx-expense'`);
        yield* phone.share(shared);
        yield* phone.publish(1);
        yield* tablet.sync;
        yield* settle;
        expect(published()).not.toContain('Secret');
        yield* partner.expectCount(`transactions WHERE external_id = 'tx-expense' OR title LIKE '%tx-expense'`, 1);
    })
);

it.effect('my other phone never publishes the old name of a category that was private until now', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, settle, published } = yield* openOwnFamily;

        yield* phone.run(ADD_CATEGORY.replace("'Mine', 'mine'", "'Secret', 'secret'"));
        yield* phone.share(shared);
        yield* settle;
        yield* phone.run(`UPDATE categories SET title = 'Gifts' WHERE sync_id = 'my-category'`);
        yield* phone.run(`UPDATE transaction_entries SET category_id = ${idOf('categories', 'my-category')}`);
        yield* phone.publish(2);
        yield* tablet.sync;
        yield* settle;
        expect(published()).not.toContain('Secret');
        yield* partner.expectCount(`categories WHERE title = 'Gifts'`, 1);
    })
);

const readLabelId = (device: OwnDevice, table: string, syncId: string) =>
    Effect.map(device.column<number>(`SELECT id AS value FROM ${table} WHERE sync_id = '${syncId}'`), ([id]) => id);

const LABEL_ACTIONS = [
    {
        label: 'category',
        table: 'categories',
        action: addAction('action', 'SET_CATEGORY', 'category_id', idOf('categories', 'my-category')),
        remove: (id: number) =>
            Effect.flatMap(CategoryService, service => service.deleteById(id)).pipe(Effect.provide(CategoryService.layer)),
        merge: (id: number, targetId: number) =>
            Effect.flatMap(CategoryService, service => service.mergeInto(id, targetId)).pipe(Effect.provide(CategoryService.layer))
    },
    {
        label: 'tag',
        table: 'tags',
        action: addAction('action', 'ADD_TAG', 'tag_id', idOf('tags', 'my-tag')),
        remove: (id: number) =>
            Effect.flatMap(TagRepository, repository => repository.deleteById(id)).pipe(Effect.provide(TagRepository.layer)),
        merge: (id: number, targetId: number) =>
            Effect.flatMap(TagRepository, repository =>
                Effect.andThen(repository.reassignTransactions(id, targetId), repository.deleteById(id))
            ).pipe(Effect.provide(TagRepository.layer))
    }
];

const OWN_RULE_CHANGES = [
    ['', null],
    [', which also switched the rule off', 'UPDATE rules SET enabled = 0'],
    [', which also changed the words of the rule', `UPDATE rule_conditions SET value = 'market'`]
] as const;

for (const { label, table, action, remove, merge } of LABEL_ACTIONS) {
    for (const how of ['deleted', 'merged']) {
        for (const [suffix, change] of OWN_RULE_CHANGES) {
            it.effect(`a new action of a rule goes away with the ${label} another phone ${how} meanwhile${suffix}`, () =>
                Effect.gen(function* () {
                    const { phone, tablet, settle } = yield* openOwnFamily;

                    yield* runAll(phone, [
                        ADD_CATEGORY,
                        ADD_CATEGORY.replace('my-category', 'other-category'),
                        ADD_TAG,
                        ADD_TAG.replace('my-tag', 'other-tag'),
                        ADD_RULE,
                        ADD_CONDITION
                    ]);
                    yield* settle;
                    yield* phone.run(action);
                    yield* phone.publish();
                    yield* TestClock.adjust(1000);

                    const id = yield* readLabelId(tablet, table, `my-${label}`);
                    const targetId = yield* readLabelId(tablet, table, `other-${label}`);

                    yield* tablet.onServices(how === 'merged' ? merge(id, targetId) : remove(id));
                    yield* isDefined(change) ? tablet.run(change) : Effect.void;
                    yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
                    expect(yield* settle).toBeLessThan(4);
                    yield* expectSameItems(phone, tablet);

                    for (const device of [phone, tablet]) {
                        yield* device.expectCount('rule_actions', 0);
                        yield* device.expectCount('rules WHERE deleted_at IS NULL', 1);
                        yield* device.expectCount(`${table} WHERE sync_id = 'other-${label}' AND deleted_at IS NULL`, 1);
                    }
                })
            );
        }
    }
}
