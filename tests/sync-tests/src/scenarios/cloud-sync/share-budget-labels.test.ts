import { TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService } from '@budgie/cloud-sync';
import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    RuleActionTypeEnum,
    RuleConditionFieldEnum,
    RuleConditionOperatorEnum,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { RecurringService } from '@budgie/recurring';
import { RuleService } from '@budgie/rules';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    countRows,
    expectLedgers,
    onShareDevice,
    pullHousehold,
    queryRows,
    refreshAllBalances,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { drainOutbox } from '../../harness/cloud/apply-harness';
import { onAutomatedDevice } from '../../harness/cloud/automation-harness';
import { prepareDevice, pullAll, syncBoth } from '../../harness/cloud/share-harness';
import { seedFamilyBudget } from '../../harness/seed/seed-family-budget';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB, RuleUpdateInputInterface } from '@budgie/contracts';

const NOW = new Date('2026-10-20T00:00:00Z');
const SERIES_ID = '01a2adf8-76f3-77a4-bb38-bd9726992833';
const EARLIER_SERIES_ID = '01a1adf8-76f3-77a4-bb38-bd9726992811';
const MONTHS = ['04', '05', '06', '07', '08', '09', '10'];
const GROCERIES = 'Groceries';
const SECRET = 'Secret';

const personal = (table: string, title: string) =>
    `(SELECT id FROM ${table} WHERE title = '${title}' AND sync_zone = '${PERSONAL_SYNC_ZONE}')`;
const addLimit = (syncId: string, title: string, amount = 20, category = personal('categories', title)) =>
    `INSERT INTO budget_category_limits (sync_id, budget_id, category_id, limit_amount)
        SELECT 'limit-${syncId}', id, ${category}, ${amount} FROM budgets`;
const addFund = (title: string, series = 'NULL', category = personal('categories', title)) =>
    `INSERT INTO budget_sinking_funds (sync_id, budget_id, category_id, name, target_amount, due_at, recurring_series_id)
        SELECT 'fund-' || lower(hex(randomblob(4))), id, ${category}, 'Fund', 12, 0, ${series} FROM budgets`;
const addSeries = (syncId: string, title = SECRET) =>
    `INSERT INTO recurring_series (sync_id, sync_zone, merchant_key, kind, period_days, amount, status, user_state, title, category_id, last_seen_at)
        VALUES ('${syncId}', '${PERSONAL_SYNC_ZONE}', 'doctor', 'EXPENSE', 30, 1, 'ACTIVE', 'SUGGESTED', 'Doctor', ${personal('categories', title)}, 0)`;
const addLimitChange = `INSERT INTO budget_limit_changes (sync_id, budget_id, category_id, previous_amount, new_amount, reason, periods_observed, period_start)
    SELECT 'limit-change', budget_id, category_id, 1, 20, 'OVER_SPENT', 1, 0 FROM budget_category_limits`;
const addTag = [
    `INSERT INTO tags (sync_id, title) VALUES ('tag-new', '${SECRET}')`,
    `UPDATE budgets SET tag_id = ${personal('tags', SECRET)}`
];
const DELETE_BUDGET = `UPDATE budgets SET deleted_at = 1`;
const ownSeedTime = `UPDATE categories SET created_at = 5 WHERE is_default = 1`;
const addRuleAction = `INSERT INTO rule_actions (sync_id, rule_id, type, category_id)
    SELECT 'action-' || lower(hex(randomblob(4))), id, 'SET_CATEGORY', ${personal('categories', SECRET)} FROM rules`;
const addTagAction = `INSERT INTO rule_actions (sync_id, rule_id, type, tag_id)
    SELECT 'action-' || lower(hex(randomblob(4))), id, 'ADD_TAG', ${personal('tags', SECRET)} FROM rules`;
const DOCTOR = personal('recurring_series', 'Doctor');
const LIMITS = `SELECT l.limit_amount || ' ' || c.title || ' ' || c.sync_zone AS value FROM budget_category_limits l
    INNER JOIN categories c ON c.id = l.category_id ORDER BY l.limit_amount`;
const CHANGES = `SELECT c.title AS value FROM budget_limit_changes l INNER JOIN categories c ON c.id = l.category_id`;
const ACTIONS = `SELECT type AS value FROM rule_actions ORDER BY 1`;
const HOUSEHOLD_NAMES = `SELECT title AS value FROM categories WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND is_default = 0
    UNION ALL SELECT title FROM tags WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'
    UNION ALL SELECT title FROM recurring_series WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' ORDER BY 1`;

const readValues = (database: DB, text: string) =>
    Effect.map(queryRows<{ readonly value: string }>(database, text), rows => rows.map(({ value }) => value));
const run = (database: DB, statements: readonly string[]) => Effect.forEach(statements, text => database.$client.unsafe(text));
const detect = (database: DB) =>
    onAutomatedDevice(
        database,
        Effect.flatMap(RecurringService, service => service.detect(NOW))
    );
const seedInsurance = (database: DB, title: string) =>
    Effect.gen(function* () {
        const seed = new TestSeedService(database);
        const account = yield* seed.account({ title: 'Wallet' });
        const [{ id: categoryId }] = yield* queryRows<{ readonly id: number }>(database, `SELECT ${personal('categories', title)} AS id`);

        for (const month of MONTHS) {
            const operatedAt = new Date(`2026-${month}-05T10:00:00Z`);

            yield* seed.manualExpense({ accountId: account.id, amount: 50_000_000, operatedAt, title: 'Allianz', categoryId });
        }

        yield* refreshAllBalances(database);
        yield* detect(database);
    });
const seedBudget = Effect.gen(function* () {
    const seed = new TestSeedService(testDb);
    const joint = yield* seed.account({ title: 'Joint' });

    yield* seed.category(SECRET);
    yield* refreshAllBalances(testDb);
    yield* seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId: joint.id });

    const budget = yield* seedFamilyBudget;

    const share = onShareDevice(
        testDb,
        Effect.flatMap(HouseholdShareService, service => Effect.andThen(service.shareAccount(joint.id), service.shareBudget(budget.id)))
    );

    return { share };
});

const startStrict = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);

    clouds.personal.isStrict = true;
    clouds.household.isStrict = true;

    return { deviceB, clouds, ...(yield* seedBudget) };
});

describe('cloud-sync/share-budget-labels', () => {
    shareDevices('two devices', it => {
        it.effect.each([
            { edit: 'a limit', added: [addLimit('new', SECRET)], shared: [SECRET] },
            { edit: 'a fund and its series', added: [addSeries(SERIES_ID), addFund(SECRET, DOCTOR)], shared: ['Doctor', SECRET] },
            {
                edit: 'a series with another private category',
                added: [addSeries(SERIES_ID), addFund(GROCERIES, DOCTOR)],
                shared: [],
                waiting: 1
            },
            {
                edit: 'a series with a known category',
                added: [addSeries(SERIES_ID, GROCERIES), addFund(GROCERIES, DOCTOR)],
                shared: ['Doctor']
            },
            {
                edit: 'a series with a known category to a fund with its shared copy',
                added: [
                    addSeries(SERIES_ID, GROCERIES),
                    addFund(GROCERIES, DOCTOR, `(SELECT category_id FROM budget_category_limits LIMIT 1)`)
                ],
                shared: ['Doctor']
            },
            {
                edit: 'a limit and removes it again',
                added: [addLimit('new', SECRET), `UPDATE budget_category_limits SET deleted_at = 1 WHERE sync_id = 'limit-new'`],
                shared: []
            },
            {
                edit: 'a fund and removes it again',
                added: [
                    addSeries(SERIES_ID, GROCERIES),
                    addFund(SECRET),
                    addFund(GROCERIES, DOCTOR, `(SELECT category_id FROM budget_category_limits)`),
                    `UPDATE budget_sinking_funds SET deleted_at = 1`
                ],
                shared: []
            },
            {
                edit: 'a series to a fund with an old private category',
                old: [addFund(SECRET)],
                added: [addSeries(SERIES_ID), `UPDATE budget_sinking_funds SET recurring_series_id = ${DOCTOR}`],
                shared: [],
                waiting: 1
            },
            { edit: 'a tag', added: addTag, shared: [SECRET] },
            { edit: 'a limit and deletes the budget', added: [addLimit('new', SECRET), DELETE_BUDGET], shared: [] },
            { edit: 'a fund and deletes the budget', added: [addSeries(SERIES_ID), addFund(SECRET, DOCTOR), DELETE_BUDGET], shared: [] },
            { edit: 'a tag and deletes the budget', added: [...addTag, DELETE_BUDGET], shared: [] },
            { edit: 'an action and deletes the rule', added: [addRuleAction, `UPDATE rules SET deleted_at = 1`], shared: [] },
            {
                edit: 'a private category to a known fund and removes the fund',
                old: [addFund(GROCERIES)],
                added: [
                    `UPDATE budget_sinking_funds SET category_id = ${personal('categories', SECRET)}`,
                    `UPDATE budget_sinking_funds SET deleted_at = 1`
                ],
                shared: []
            },
            {
                edit: 'a limit, removes it and adds one with a category of the same name',
                added: [
                    `INSERT INTO categories (sync_id, sync_zone, title, icon) SELECT 'hidden', sync_zone, 'Hidden', icon
                        FROM categories WHERE title = '${SECRET}'`,
                    `INSERT INTO categories (sync_id, sync_zone, title, icon, parent_id) SELECT 'twin', sync_zone, title, icon,
                        (SELECT id FROM categories WHERE sync_id = 'hidden') FROM categories WHERE title = '${SECRET}'`,
                    addLimit('twin', SECRET, 20, `(SELECT id FROM categories WHERE sync_id = 'twin')`),
                    `UPDATE budget_category_limits SET deleted_at = 1 WHERE sync_id = 'limit-twin'`,
                    addLimit('new', SECRET, 30, `(SELECT id FROM categories WHERE title = '${SECRET}' AND sync_id <> 'twin')`)
                ],
                shared: [SECRET]
            },
            {
                edit: 'a limit that is adjusted and then removed',
                added: [
                    addLimit('new', SECRET),
                    `${addLimitChange} WHERE sync_id = 'limit-new'`,
                    `UPDATE budget_category_limits SET deleted_at = 1 WHERE sync_id = 'limit-new'`
                ],
                shared: []
            }
        ])('shares only the private names in use when the owner adds $edit', ({ old = [], added, shared, waiting = 0 }) =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { share } = yield* seedBudget;

                yield* run(testDb, [addLimit('first', GROCERIES)]);
                yield* share;
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');
                yield* run(testDb, old);
                yield* drainOutbox(testDb, clouds);
                yield* run(testDb, added);
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');

                expect(yield* readValues(deviceB, HOUSEHOLD_NAMES)).toEqual(shared);
                expect(yield* countRows(deviceB, 'budgets')).toBe(1);
                expect(yield* countRows(deviceB, 'sync_pending')).toBe(waiting);

                for (const table of ['budgets', 'rules']) {
                    const alive = `${table} WHERE deleted_at IS NULL`;

                    expect(yield* countRows(deviceB, alive)).toBe(yield* countRows(testDb, alive));
                }
            })
        );

        it.effect('shares a private name that is added before the shared budget is first uploaded', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { share } = yield* seedBudget;

                yield* share;
                yield* run(testDb, [addLimit('new', SECRET)]);
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');

                expect(yield* readValues(deviceB, HOUSEHOLD_NAMES)).toEqual([SECRET]);
                expect(yield* countRows(deviceB, 'sync_pending')).toBe(0);
            })
        );

        it.effect.each([
            {
                fund: 'an old private fund',
                title: SECRET,
                upload: drainOutbox,
                isConfirmed: true,
                edit: 'budget_sinking_funds SET target_amount = 77'
            },
            {
                fund: 'a fund whose upload was not confirmed',
                title: GROCERIES,
                upload: uploadDevice,
                isConfirmed: false,
                edit: `budgets SET name = 'Trip'`
            }
        ])('keeps $fund removed when the other device edits the budget', ({ title, upload, isConfirmed, edit }) =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const { share } = yield* seedBudget;

                clouds.household.isStrict = true;
                yield* share;
                yield* uploadDevice(testDb, clouds);
                yield* run(testDb, [
                    `CREATE TEMP TABLE confirmed AS SELECT * FROM sync_record WHERE record_type = 'Budget'`,
                    addFund(title)
                ]);
                yield* upload(testDb, clouds);
                yield* pullAll(deviceB, clouds, 'tablet');
                yield* run(deviceB, [`UPDATE ${edit}`]);
                yield* run(testDb, [
                    ...(isConfirmed ? [] : ['INSERT OR REPLACE INTO sync_record SELECT * FROM confirmed']),
                    `UPDATE budget_sinking_funds SET deleted_at = 1`
                ]);
                yield* syncBoth(deviceB, clouds);

                for (const database of [testDb, deviceB]) {
                    expect(yield* countRows(database, 'budget_sinking_funds WHERE deleted_at IS NULL')).toBe(0);
                }
            })
        );

        it.effect.each(['owner', 'member'])('keeps the category private that detection gives to a shared series: %s', side =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { share } = yield* seedBudget;

                yield* seedInsurance(testDb, GROCERIES);
                yield* run(testDb, [addFund(GROCERIES, personal('recurring_series', 'Allianz'))]);
                yield* share;
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');

                if (side === 'owner') {
                    yield* run(testDb, [`UPDATE transaction_entries SET category_id = ${personal('categories', SECRET)}`]);
                    yield* detect(testDb);
                    yield* uploadDevice(testDb, clouds);
                } else {
                    yield* new TestSeedService(deviceB).category(SECRET);
                    yield* seedInsurance(deviceB, SECRET);
                    yield* uploadDevice(deviceB, clouds);
                }
                yield* pullHousehold(testDb, clouds, 'phone');
                yield* pullHousehold(deviceB, clouds, 'member');

                for (const database of [testDb, deviceB]) {
                    expect(yield* readValues(database, HOUSEHOLD_NAMES)).toEqual(['Allianz']);
                    yield* expectLedgers(database);
                }
            })
        );

        it.effect('keeps a category private when the rule form saves an action again that the other device removed', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const { share } = yield* seedBudget;
                const saveRule = (database: DB, value: string, action: NonNullable<RuleUpdateInputInterface['actions']>[number]) =>
                    Effect.gen(function* () {
                        const [{ id }] = yield* queryRows<{ readonly id: number }>(database, 'SELECT id FROM rules');
                        const condition = { field: RuleConditionFieldEnum.TITLE, operator: RuleConditionOperatorEnum.CONTAINS, value };

                        yield* Effect.flatMap(RuleService, service =>
                            service.updateById(id, { conditions: [{ ...condition, secondaryValue: null }], actions: [action] })
                        ).pipe(Effect.provide(RuleService.layer), Effect.provideService(Db, database));
                    });
                const readId = (database: DB, text: string) =>
                    Effect.map(queryRows<{ readonly id: number }>(database, `SELECT ${text} AS id`), ([{ id }]) => id);
                const setSecret = (database: DB) =>
                    Effect.map(readId(database, personal('categories', SECRET)), categoryId => ({
                        type: RuleActionTypeEnum.SET_CATEGORY,
                        categoryId,
                        tagId: null,
                        accountId: null
                    }));

                yield* saveRule(testDb, 'Coffee', yield* setSecret(testDb));
                yield* uploadDevice(testDb, clouds);
                yield* pullAll(deviceB, clouds, 'tablet');
                yield* saveRule(deviceB, 'Tea', yield* setSecret(deviceB));
                yield* saveRule(testDb, 'Coffee', {
                    type: RuleActionTypeEnum.CONVERT_TO_TRANSFER,
                    categoryId: null,
                    tagId: null,
                    accountId: yield* readId(testDb, `(SELECT id FROM accounts WHERE title = 'Joint')`)
                });
                yield* share;
                yield* syncBoth(deviceB, clouds);

                for (const database of [testDb, deviceB]) {
                    expect(yield* readValues(database, HOUSEHOLD_NAMES)).toEqual([]);
                    expect(yield* readValues(database, 'SELECT type AS value FROM rule_actions')).toEqual(['CONVERT_TO_TRANSFER']);
                    expect(yield* readValues(database, `SELECT value FROM rule_conditions WHERE value = 'Tea'`)).toEqual(['Tea']);
                }
            })
        );

        it.effect('keeps an old private series private when sync merges it with its duplicate', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const { share } = yield* seedBudget;

                yield* run(testDb, [addLimit('first', GROCERIES)]);
                yield* share;
                yield* uploadDevice(testDb, clouds);
                yield* run(testDb, [addSeries(SERIES_ID, GROCERIES), addFund(GROCERIES, DOCTOR)]);
                yield* drainOutbox(testDb, clouds);
                yield* run(deviceB, [addSeries(EARLIER_SERIES_ID, GROCERIES)]);
                yield* uploadDevice(deviceB, clouds);
                yield* pullAll(testDb, clouds, 'phone');
                yield* uploadDevice(testDb, clouds);

                expect(
                    yield* countRows(
                        testDb,
                        `budget_sinking_funds f INNER JOIN recurring_series s ON s.id = f.recurring_series_id
                    WHERE s.sync_id = '${EARLIER_SERIES_ID}'`
                    )
                ).toBe(1);
                expect(yield* readValues(testDb, HOUSEHOLD_NAMES)).toEqual([]);
            })
        );

        it.effect('keeps the history of a removed limit whose category arrives after the budget', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { share } = yield* seedBudget;

                yield* run(testDb, [addLimit('old', SECRET), addLimitChange]);
                yield* share;
                yield* uploadDevice(testDb, clouds);
                yield* run(testDb, [`UPDATE budget_category_limits SET deleted_at = 1`]);
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member', { order: 'reverse', chunkSize: 1 });

                expect(yield* readValues(deviceB, CHANGES)).toEqual([SECRET]);
            })
        );

        it.effect('keeps the history of a removed limit when the other device renames the budget before it downloads', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);

                clouds.personal.isStrict = true;
                yield* seedBudget;
                yield* syncBoth(deviceB, clouds);
                yield* new TestSeedService(testDb).category('Later');
                yield* run(testDb, [addLimit('old', 'Later'), addLimitChange, `UPDATE budget_category_limits SET deleted_at = 1`]);
                yield* run(deviceB, [`UPDATE budgets SET name = 'Renamed'`]);
                yield* uploadDevice(testDb, clouds);
                yield* Effect.exit(uploadDevice(deviceB, clouds));
                yield* pullAll(deviceB, clouds, 'tablet');
                yield* syncBoth(deviceB, clouds);

                for (const database of [testDb, deviceB]) {
                    expect(yield* readValues(database, CHANGES)).toEqual(['Later']);
                    expect(yield* readValues(database, 'SELECT name AS value FROM budgets')).toEqual(['Renamed']);
                }
            })
        );

        it.effect.each([SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT])(
            'keeps a removed limit and its history when the category comes in a later download: %s',
            role =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* startHousehold(role);
                    const { share } = yield* seedBudget;
                    const isMember = role === SyncZoneRoleEnum.PARTICIPANT;
                    const pull = isMember ? pullHousehold(deviceB, clouds, 'member') : pullAll(deviceB, clouds, 'tablet');
                    const holdCategories = (from: string, to: string) =>
                        run(testDb, [
                            `UPDATE sync_outbox SET sync_zone = '${to}' WHERE record_type = 'Category' AND sync_zone = '${from}'`
                        ]);
                    const zone = isMember ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE;

                    clouds.personal.isStrict = true;
                    clouds.household.isStrict = true;
                    yield* run(testDb, [addLimit('old', SECRET), addLimitChange]);
                    yield* share.pipe(Effect.when(Effect.succeed(isMember)));
                    yield* run(testDb, [`UPDATE budget_category_limits SET deleted_at = 1`]);
                    yield* holdCategories(zone, 'held');
                    yield* uploadDevice(testDb, clouds);
                    yield* pull;
                    yield* run(deviceB, [`UPDATE budgets SET name = 'Renamed'`]);
                    yield* Effect.exit(uploadDevice(deviceB, clouds));
                    yield* holdCategories('held', zone);
                    yield* uploadDevice(testDb, clouds);
                    yield* pull;
                    yield* uploadDevice(deviceB, clouds);
                    yield* pullAll(testDb, clouds, 'phone');

                    for (const database of [testDb, deviceB]) {
                        expect(yield* readValues(database, CHANGES)).toEqual([SECRET]);
                        expect(yield* countRows(database, 'budget_category_limits')).toBe(1);
                        expect(yield* countRows(database, 'sync_pending')).toBe(0);
                    }
                })
        );

        it.effect.each([true, false])(
            'keeps a fund deleted that got a private category first and is edited elsewhere, edited copy first: %s',
            isEditFirst =>
                Effect.gen(function* () {
                    const { deviceB, clouds, share } = yield* startStrict;

                    yield* run(testDb, [addFund(GROCERIES)]);
                    yield* share;
                    yield* syncBoth(deviceB, clouds);
                    yield* run(testDb, [
                        `UPDATE budget_sinking_funds SET category_id = ${personal('categories', SECRET)} WHERE deleted_at IS NULL`,
                        `UPDATE budget_sinking_funds SET deleted_at = 1`
                    ]);
                    yield* run(deviceB, [`UPDATE budget_sinking_funds SET target_amount = 30`]);
                    yield* isEditFirst ? uploadDevice(deviceB, clouds) : Effect.void;
                    yield* syncBoth(deviceB, clouds);
                    yield* syncBoth(deviceB, clouds);

                    for (const database of [testDb, deviceB]) {
                        expect(yield* countRows(database, 'budget_sinking_funds WHERE deleted_at IS NULL')).toBe(0);
                        expect(yield* countRows(database, 'sync_pending')).toBe(0);
                    }
                })
        );

        it.effect('keeps both limits when two private categories look the same as the shared one', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const { share } = yield* seedBudget;
                const original = `(SELECT id FROM categories WHERE title = '${SECRET}' AND sync_id <> 'same-title')`;

                yield* run(testDb, [
                    `INSERT INTO categories (sync_id, sync_zone, title, icon, created_at)
                        SELECT 'same-title', sync_zone, title, icon, created_at FROM categories WHERE title = '${SECRET}'`
                ]);
                yield* uploadDevice(testDb, clouds);
                yield* pullAll(deviceB, clouds, 'tablet');
                yield* run(deviceB, [addLimit('tablet', SECRET, 20, original)]);
                yield* run(testDb, [addLimit('phone', SECRET, 10, `(SELECT id FROM categories WHERE sync_id = 'same-title')`)]);
                yield* share;
                yield* uploadDevice(testDb, clouds);
                yield* pullAll(deviceB, clouds, 'tablet');
                yield* uploadDevice(deviceB, clouds);

                expect(
                    yield* readValues(deviceB, `SELECT CAST(limit_amount AS TEXT) AS value FROM budget_category_limits ORDER BY 1`)
                ).toEqual(['10', '20']);
            })
        );

        it.effect.each([GROCERIES, SECRET].flatMap(title => [true, false].map(isUploadedFirst => ({ title, isUploadedFirst }))))(
            'keeps one limit, category and tag when both devices add $title while the budget is shared, upload first: $isUploadedFirst',
            ({ title, isUploadedFirst }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, share } = yield* startStrict;

                    yield* run(testDb, [addTag[0]]);
                    yield* uploadDevice(testDb, clouds);
                    yield* pullAll(deviceB, clouds, 'tablet');
                    yield* run(deviceB, [
                        ownSeedTime,
                        addLimit('tablet', title),
                        addLimitChange,
                        addFund(SECRET),
                        addRuleAction,
                        addTagAction
                    ]);
                    yield* run(testDb, [addLimit('phone', title, 10), addFund(SECRET), addRuleAction, addTagAction]);
                    yield* share;
                    yield* uploadDevice(testDb, clouds);
                    yield* isUploadedFirst ? uploadDevice(deviceB, clouds) : Effect.void;
                    yield* pullAll(deviceB, clouds, 'tablet');
                    yield* uploadDevice(deviceB, clouds);
                    yield* pullAll(testDb, clouds, 'phone');
                    yield* uploadDevice(testDb, clouds);
                    yield* pullAll(deviceB, clouds, 'tablet');

                    const expectSettled = (database: DB) =>
                        Effect.gen(function* () {
                            expect(yield* readValues(database, LIMITS)).toEqual([`10 ${title} ${HOUSEHOLD_SYNC_ZONE}`]);
                            expect(yield* readValues(database, CHANGES)).toEqual([title]);
                            expect(yield* countRows(database, 'budget_sinking_funds')).toBe(2);
                            expect(yield* readValues(database, ACTIONS)).toEqual(['ADD_TAG', 'CONVERT_TO_TRANSFER', 'SET_CATEGORY']);
                            expect(yield* countRows(database, 'sync_pending')).toBe(0);
                            yield* expectLedgers(database);
                        });

                    yield* expectSettled(testDb);
                    yield* expectSettled(deviceB);
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.PARTICIPANT);
                    yield* pullHousehold(deviceB, clouds, 'member');
                    yield* expectSettled(deviceB);
                    yield* run(testDb, [`UPDATE budgets SET name = 'Edited later'`]);
                    yield* uploadDevice(testDb, clouds);
                    yield* pullHousehold(deviceB, clouds, 'member');
                    expect(yield* readValues(deviceB, `SELECT name AS value FROM budgets`)).toEqual(['Edited later']);
                })
        );
    });
});
