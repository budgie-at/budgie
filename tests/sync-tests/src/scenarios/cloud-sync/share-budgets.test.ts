import { TestSeedService } from '@budgie-at/test-kit';
import { BudgetRepository, computeSpent } from '@budgie/budget';
import {
    HouseholdShareStateEnum,
    SyncApplyService,
    SyncUploadService,
    SyncOutboxRepository,
    HouseholdShareService
} from '@budgie/cloud-sync';
import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    BudgetCategoryLimitEntityTable,
    BudgetEntityTable,
    BudgetKindEnum,
    BudgetPeriodEnum,
    BudgetSinkingFundEntityTable,
    Db,
    InstrumentEntityTable,
    RecurringSeriesEntityTable,
    RecurringSeriesKindEnum,
    RecurringSeriesStatusEnum,
    RecurringSeriesUserStateEnum,
    RuleActionEntityTable,
    RuleActionTypeEnum,
    SyncRecordTypeEnum,
    SyncResetRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    testDb,
    refreshAllBalances,
    uploadDevice,
    OPERATED_AT,
    countRows,
    onShareDevice,
    queryRows,
    reconcileDevice,
    shareDevices,
    expectLedgers,
    expectNoRejections,
    pullHousehold,
    pullZones,
    readOutboxRows,
    startHousehold
} from '../../harness';
import { drainOutbox } from '../../harness/cloud/apply-harness';
import { openRecord } from '../../harness/cloud/merge-records';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { SyncApplyBatchInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

const PERIOD_START = new Date('2026-10-01T00:00:00Z');
const NEXT_PERIOD_START = new Date('2026-11-01T00:00:00Z');
const GROCERIES_ID = 11;
const SERIES_ID = '01a2adf8-76f3-77a4-bb38-bd9726992833';
const SHARED_SPENT = 5_000_000;
const PRIVATE_SPENT = 1_000_000;

const readSharedSpent = (database: DB, isShared: boolean) =>
    Effect.gen(function* () {
        const budget = yield* database.query.BudgetEntityTable.findFirst();

        return yield* (yield* BudgetRepository).findBudgetSpentEntries(PERIOD_START, NEXT_PERIOD_START, 1, isShared ? budget?.id : null);
    }).pipe(
        Effect.provide(BudgetRepository.layer),
        Effect.provideService(Db, database),
        Effect.map(entries => computeSpent(entries, 1).spentOverall)
    );

const seedBudgetFixture = Effect.gen(function* () {
    const seed = new TestSeedService(testDb);
    const joint = yield* seed.account({ title: 'Joint' });
    const wallet = yield* seed.account({ title: 'Wallet' });
    const [instrument] = yield* testDb.select().from(InstrumentEntityTable).orderBy(InstrumentEntityTable.id);
    const trip = yield* seed.tag('family trip');

    yield* seed.manualExpense({
        accountId: joint.id,
        amount: SHARED_SPENT,
        operatedAt: OPERATED_AT,
        title: 'Groceries run',
        categoryId: GROCERIES_ID
    });
    yield* seed.manualExpense({
        accountId: wallet.id,
        amount: PRIVATE_SPENT,
        operatedAt: OPERATED_AT,
        title: 'Private snack',
        categoryId: GROCERIES_ID
    });
    yield* refreshAllBalances(testDb);

    const [budget] = yield* testDb
        .insert(BudgetEntityTable)
        .values({
            name: 'Family',
            kind: BudgetKindEnum.MAIN,
            period: BudgetPeriodEnum.MONTHLY,
            periodStartDay: 1,
            useLastDayOfMonth: false,
            overallLimit: 100_000_000,
            otherLimit: 10_000_000,
            instrumentId: instrument.id,
            tagId: trip.id
        })
        .returning();

    yield* testDb.insert(BudgetCategoryLimitEntityTable).values({ budgetId: budget.id, categoryId: GROCERIES_ID, limitAmount: 30_000_000 });

    return { joint, budget };
});

const shareEverything = (database: DB, accountId: number, budgetId: number) =>
    onShareDevice(
        database,
        Effect.flatMap(HouseholdShareService, service =>
            service.shareAccount(accountId).pipe(Effect.andThen(service.shareBudget(budgetId)))
        )
    );

const addInsuranceFund = (budgetId: number) =>
    Effect.gen(function* () {
        yield* testDb.$client.unsafe(
            `INSERT INTO recurring_series (sync_id, sync_zone, merchant_key, kind, period_days, amount, status, user_state, title, last_seen_at)
            VALUES (?, ?, 'insurance', 'EXPENSE', 30, 1000000, 'ACTIVE', 'CONFIRMED', 'Insurance', 0)`,
            [SERIES_ID, PERSONAL_SYNC_ZONE]
        );
        yield* testDb.$client.unsafe(
            `INSERT INTO budget_sinking_funds (sync_id, budget_id, category_id, name, target_amount, due_at, recurring_series_id)
            SELECT 'fund', budget_id, category_id, 'Insurance', 12000000, 0, (SELECT id FROM recurring_series) FROM budget_category_limits WHERE budget_id = ?`,
            [budgetId]
        );
    });

const startBudgetShare = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
    const { joint, budget } = yield* seedBudgetFixture;

    yield* uploadDevice(testDb, clouds);
    yield* shareEverything(testDb, joint.id, budget.id);
    yield* uploadDevice(testDb, clouds);

    return { deviceB, clouds, budget };
});

describe('cloud-sync/share-budgets', () => {
    shareDevices('two devices', it => {
        it.effect('retains ownership and clears tombstone tags after resetting shared budgets', () =>
            Effect.gen(function* () {
                const { budget } = yield* startBudgetShare;
                yield* onShareDevice(
                    testDb,
                    Effect.gen(function* () {
                        yield* (yield* SyncResetRepository).clearSyncState();
                        yield* (yield* SyncOutboxRepository).enqueueAll(PERSONAL_SYNC_ZONE);
                        const status = yield* (yield* HouseholdShareService).findBudgetShareStatus(budget.id);
                        expect(status.state).toBe(HouseholdShareStateEnum.SHARED_BY_ME);
                        expect(status).not.toHaveProperty('ownerName');
                        const batch = yield* (yield* SyncUploadService).pending(1000, new Set(), [PERSONAL_SYNC_ZONE], null);
                        const tombstone = batch.saves
                            .flatMap(save => save.records)
                            .find(record => record.recordType === SyncRecordTypeEnum.BUDGET);
                        expect(tombstone).toBeDefined();
                        expect(tombstone?.encryptedFields['movedTo']).toBe(HOUSEHOLD_SYNC_ZONE);
                        expect(
                            yield* queryRows(testDb, 'SELECT system_fields FROM sync_record WHERE sync_zone = ? AND sync_id = ?', [
                                PERSONAL_SYNC_ZONE,
                                tombstone?.recordName ?? ''
                            ])
                        ).toEqual([{ system_fields: null }]);
                    }).pipe(Effect.provide([SyncResetRepository.layer, SyncOutboxRepository.layer]))
                );
            })
        );
        it.effect('moves a budget with its limits to the household and keeps spending equal on both devices after edits on each', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, budget } = yield* startBudgetShare;

                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member'));
                expect(yield* queryRows(deviceB, `SELECT name, sync_zone, overall_limit FROM budgets`)).toEqual([
                    { name: 'Family', sync_zone: HOUSEHOLD_SYNC_ZONE, overall_limit: 100_000_000 }
                ]);
                expect(
                    yield* queryRows(
                        deviceB,
                        `SELECT c.title AS category, c.sync_zone AS zone, l.limit_amount AS amount FROM budget_category_limits l INNER JOIN categories c ON c.id = l.category_id`
                    )
                ).toEqual([{ category: 'Groceries', zone: HOUSEHOLD_SYNC_ZONE, amount: 30_000_000 }]);
                expect(
                    yield* queryRows(
                        deviceB,
                        `SELECT g.title AS title, g.sync_zone AS zone FROM budgets b INNER JOIN tags g ON g.id = b.tag_id`
                    )
                ).toEqual([{ title: 'family trip', zone: HOUSEHOLD_SYNC_ZONE }]);
                expect(yield* readSharedSpent(testDb, true)).toBe(SHARED_SPENT);
                expect(yield* readSharedSpent(deviceB, true)).toBe(SHARED_SPENT);
                expect(yield* readSharedSpent(testDb, false)).toBe(SHARED_SPENT + PRIVATE_SPENT);
                expect(yield* readSharedSpent(deviceB, false)).toBe(0);

                yield* deviceB.$client.unsafe(`UPDATE budgets SET overall_limit = 120000000 WHERE sync_zone = ?`, [HOUSEHOLD_SYNC_ZONE]);
                yield* new TestSeedService(deviceB).manualExpense({
                    accountId: (yield* queryRows<{ readonly id: number }>(deviceB, `SELECT id FROM accounts`))[0].id,
                    amount: 2_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Member groceries'
                });
                yield* refreshAllBalances(deviceB);
                yield* reconcileDevice(deviceB);
                yield* testDb.$client.unsafe(`UPDATE budget_category_limits SET limit_amount = 35000000 WHERE sync_zone = ?`, [
                    HOUSEHOLD_SYNC_ZONE
                ]);
                yield* uploadDevice(deviceB, clouds);
                yield* pullHousehold(testDb, clouds, 'owner');
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');
                yield* pullHousehold(testDb, clouds, 'owner');

                for (const database of [testDb, deviceB]) {
                    expect(
                        yield* queryRows(database, `SELECT overall_limit FROM budgets WHERE sync_zone = ?`, [HOUSEHOLD_SYNC_ZONE])
                    ).toEqual([{ overall_limit: 120_000_000 }]);
                    expect(
                        yield* queryRows(database, `SELECT limit_amount FROM budget_category_limits WHERE sync_zone = ?`, [
                            HOUSEHOLD_SYNC_ZONE
                        ])
                    ).toEqual([{ limit_amount: 35_000_000 }]);
                    expect(yield* readSharedSpent(database, true)).toBe(SHARED_SPENT + 2_000_000);
                    expect(yield* countRows(database, `sync_pending`)).toBe(0);
                    yield* expectLedgers(database);
                }

                expect(yield* countRows(testDb, `sync_outbox`)).toBe(0);
                expect(
                    yield* onShareDevice(
                        testDb,
                        Effect.flatMap(HouseholdShareService, service => service.findSharedBudgetIds)
                    )
                ).toEqual([budget.id]);
            })
        );

        it.effect('gives the member private categories, tags and series added to a budget and a rule after the share', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, budget } = yield* seedBudgetFixture;
                const rule = yield* seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId: joint.id });

                yield* shareEverything(testDb, joint.id, budget.id);
                yield* uploadDevice(testDb, clouds);

                const seed = new TestSeedService(testDb);
                const { id: categoryId } = yield* seed.category('Custom');
                const { id: tagId } = yield* seed.tag('private');
                const [series] = yield* testDb
                    .insert(RecurringSeriesEntityTable)
                    .values({
                        merchantKey: 'insurance',
                        kind: RecurringSeriesKindEnum.EXPENSE,
                        periodDays: 30,
                        amount: 1_000_000,
                        status: RecurringSeriesStatusEnum.ACTIVE,
                        userState: RecurringSeriesUserStateEnum.CONFIRMED,
                        title: 'Insurance',
                        categoryId,
                        lastSeenAt: OPERATED_AT
                    })
                    .returning();

                yield* testDb.insert(BudgetCategoryLimitEntityTable).values({ budgetId: budget.id, categoryId, limitAmount: 20_000_000 });
                yield* testDb.insert(BudgetSinkingFundEntityTable).values({
                    budgetId: budget.id,
                    name: 'Insurance',
                    categoryId,
                    targetAmount: 12_000_000,
                    dueAt: NEXT_PERIOD_START,
                    recurringSeriesId: series.id
                });
                yield* testDb.insert(RuleActionEntityTable).values([
                    { ruleId: rule.id, type: RuleActionTypeEnum.SET_CATEGORY, categoryId },
                    { ruleId: rule.id, type: RuleActionTypeEnum.ADD_TAG, tagId }
                ]);
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member'));

                const added = `SELECT c.title || ' ' || c.sync_zone || ' ' || l.limit_amount AS label
                        FROM budget_category_limits l INNER JOIN categories c ON c.id = l.category_id
                    UNION ALL SELECT f.name || ' ' || c.title || ' ' || s.title || ' ' || s.sync_zone FROM budget_sinking_funds f
                        INNER JOIN categories c ON c.id = f.category_id INNER JOIN recurring_series s ON s.id = f.recurring_series_id
                    UNION ALL SELECT a.type || ' ' || COALESCE(c.title, g.title) || ' ' || COALESCE(c.sync_zone, g.sync_zone) FROM rule_actions a
                        LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN tags g ON g.id = a.tag_id WHERE a.account_id IS NULL
                    ORDER BY 1`;

                for (const database of [testDb, deviceB]) {
                    expect(yield* queryRows(database, added)).toEqual(
                        [
                            'ADD_TAG private household',
                            'Custom household 20000000',
                            'Groceries household 30000000',
                            'Insurance Custom Insurance household',
                            'SET_CATEGORY Custom household'
                        ].map(label => ({ label }))
                    );
                    expect(yield* countRows(database, `sync_pending`)).toBe(0);
                    expect(yield* countRows(database, `sync_outbox`)).toBe(0);
                    yield* expectLedgers(database);
                }
            })
        );

        it.effect.each([
            {
                name: 'every limit when their categories have the same title under other parents',
                parents: ['Car', 'House'],
                isSharedFirst: false
            },
            {
                name: 'every limit when their categories have the same title under other parents',
                parents: ['Car', 'House'],
                isSharedFirst: true
            },
            { name: 'one limit when their categories are a private one and its household copy', parents: ['Car'], isSharedFirst: true }
        ])('keeps $name, budget shared first: $isSharedFirst', ({ parents, isSharedFirst }) =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, budget } = yield* seedBudgetFixture;
                const seed = new TestSeedService(testDb);
                const share = Effect.andThen(shareEverything(testDb, joint.id, budget.id), uploadDevice(testDb, clouds));
                const readLimits = (database: DB) =>
                    queryRows<{ readonly amount: number }>(
                        database,
                        `SELECT limit_amount AS amount FROM budget_category_limits ORDER BY 1`
                    ).pipe(Effect.map(rows => rows.map(({ amount }) => amount)));

                if (isSharedFirst) {
                    yield* share;
                }
                for (const parent of parents) {
                    const { id: parentId } = yield* seed.category(parent);
                    const { id: categoryId } = yield* seed.category('Custom');

                    yield* testDb.$client.unsafe(`UPDATE categories SET parent_id = ? WHERE id = ?`, [parentId, categoryId]);
                    yield* testDb
                        .insert(BudgetCategoryLimitEntityTable)
                        .values({ budgetId: budget.id, categoryId, limitAmount: 40_000_000 });
                    yield* parents.length === 1 ? uploadDevice(testDb, clouds) : Effect.void;
                }
                yield* pullHousehold(deviceB, clouds, 'member');

                if (parents.length === 1) {
                    yield* testDb.$client.unsafe(
                        `INSERT INTO budget_category_limits (sync_id, budget_id, category_id, limit_amount)
                        SELECT 'again', ?, id, 40000000 FROM categories WHERE title = 'Custom' AND sync_zone = ?`,
                        [budget.id, PERSONAL_SYNC_ZONE]
                    );
                }
                yield* isSharedFirst ? uploadDevice(testDb, clouds) : share;
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');

                const expected = [30_000_000, ...parents.map(() => 40_000_000)];

                expect(yield* readLimits(testDb)).toEqual(expected);
                expect(yield* readLimits(deviceB)).toEqual(expected);
                expect(yield* countRows(testDb, `sync_outbox`)).toBe(0);
                expect(yield* countRows(deviceB, `sync_pending`)).toBe(0);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('keeps a new category title when a member adds a limit with the same built-in category', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, budget } = yield* startBudgetShare;
                const addLimit = (database: DB, budgetId: number) =>
                    database.$client.unsafe(
                        `INSERT INTO budget_category_limits (sync_id, budget_id, category_id, limit_amount)
                        VALUES ('limit', ?, ?, 20000000)`,
                        [budgetId, GROCERIES_ID + 1]
                    );

                yield* pullHousehold(deviceB, clouds, 'member');
                yield* addLimit(testDb, budget.id);
                yield* reconcileDevice(testDb);
                yield* testDb.$client.unsafe(
                    `UPDATE categories SET title = 'Eating out' WHERE sync_zone = ? AND sync_id = (SELECT sync_id FROM categories WHERE id = ?)`,
                    [HOUSEHOLD_SYNC_ZONE, GROCERIES_ID + 1]
                );
                yield* uploadDevice(testDb, clouds);
                yield* addLimit(deviceB, (yield* queryRows<{ readonly id: number }>(deviceB, `SELECT id FROM budgets`))[0].id);
                yield* reconcileDevice(deviceB);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member'));
                yield* uploadDevice(deviceB, clouds);
                expectNoRejections(yield* pullHousehold(testDb, clouds, 'owner'));

                for (const database of [testDb, deviceB]) {
                    expect(
                        yield* queryRows(
                            database,
                            `SELECT c.title AS title FROM budget_category_limits l INNER JOIN categories c ON c.id = l.category_id ORDER BY 1`
                        )
                    ).toEqual([{ title: 'Eating out' }, { title: 'Groceries' }]);
                }
            })
        );

        it.effect('uses the shared copy of a built-in category that the budget already named elsewhere', () =>
            Effect.gen(function* () {
                const { clouds, budget } = yield* startBudgetShare;

                yield* testDb.$client.unsafe(
                    `INSERT INTO budget_sinking_funds (sync_id, budget_id, category_id, name, target_amount, due_at) VALUES ('fund', ?, ?, 'Food', 40, 0)`,
                    [budget.id, GROCERIES_ID]
                );
                yield* uploadDevice(testDb, clouds);

                expect(
                    yield* queryRows(
                        testDb,
                        `SELECT c.sync_zone FROM budget_sinking_funds f INNER JOIN categories c ON c.id = f.category_id`
                    )
                ).toEqual([{ sync_zone: HOUSEHOLD_SYNC_ZONE }]);
            })
        );

        it.effect('keeps syncing a shared budget that arrived before its built-in category', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startBudgetShare;

                yield* pullZones(deviceB, clouds.household, 'member', [HOUSEHOLD_SYNC_ZONE], { chunkSize: 1, order: 'reverse' });
                yield* reconcileDevice(deviceB);
                expect(yield* readOutboxRows(deviceB)).toEqual([]);

                yield* deviceB.$client.unsafe(`UPDATE budget_category_limits SET limit_amount = 35000000`);
                yield* uploadDevice(deviceB, clouds);
                expectNoRejections(yield* pullHousehold(testDb, clouds, 'owner'));

                expect(yield* queryRows(testDb, `SELECT limit_amount FROM budget_category_limits`)).toEqual([{ limit_amount: 35_000_000 }]);
            })
        );

        it.effect.each([
            {
                name: 'limit',
                attach: `INSERT INTO budget_category_limits (sync_id, budget_id, category_id, limit_amount) SELECT 'old', b.id, c.id, 20 FROM budgets b, categories c`,
                edit: `UPDATE budget_category_limits SET limit_amount = 40 WHERE sync_id <> 'old'`
            },
            {
                name: 'fund',
                attach: `INSERT INTO budget_sinking_funds (sync_id, budget_id, category_id, name, target_amount, due_at) SELECT 'old', b.id, c.id, 'Old', 20, 0 FROM budgets b, categories c`,
                edit: `INSERT INTO budget_sinking_funds (sync_id, budget_id, category_id, name, target_amount, due_at) SELECT 'new', id, 11, 'New', 40, 0 FROM budgets`
            },
            {
                name: 'rule action',
                attach: `INSERT INTO rule_actions (sync_id, rule_id, type, category_id) SELECT 'old', r.id, 'SET_CATEGORY', c.id FROM rules r, categories c`,
                edit: `DELETE FROM rule_actions WHERE sync_id <> 'old'`
            }
        ])('keeps the private category of an old $name hidden when the owner edits another one', ({ attach, edit }) =>
            Effect.gen(function* () {
                const { clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, budget } = yield* seedBudgetFixture;

                yield* seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId: joint.id });
                yield* new TestSeedService(testDb).category('Secret');
                yield* shareEverything(testDb, joint.id, budget.id);
                yield* uploadDevice(testDb, clouds);
                yield* testDb.$client.unsafe(`${attach} WHERE c.title = 'Secret'`);
                yield* drainOutbox(testDb, clouds);
                yield* testDb.$client.unsafe(edit);
                expect(yield* countRows(testDb, `sync_outbox`)).toBe(1);
                yield* uploadDevice(testDb, clouds);

                const titles = clouds.household
                    .pull('member')
                    .flatMap(({ records }) => records.map(openRecord))
                    .map(({ encryptedFields }) => encryptedFields['title']);

                expect(titles).toContain('Groceries');
                expect(titles).not.toContain('Secret');
            })
        );

        it.effect.each(['', `UPDATE budgets SET name = 'Edited'`])(
            'does not share a private series that sync itself gave to a fund, own edit: "%s"',
            edit =>
                Effect.gen(function* () {
                    const { clouds, budget } = yield* startBudgetShare;

                    yield* testDb.$client.unsafe(`INSERT OR REPLACE INTO sync_apply_state (id, is_applying) VALUES (1, 1)`);
                    yield* addInsuranceFund(budget.id);
                    yield* testDb.$client.unsafe(`UPDATE sync_apply_state SET is_applying = 0`);
                    yield* edit === '' ? Effect.void : testDb.$client.unsafe(edit);
                    yield* uploadDevice(testDb, clouds);

                    expect(yield* queryRows(testDb, `SELECT sync_zone FROM recurring_series`)).toEqual([{ sync_zone: PERSONAL_SYNC_ZONE }]);
                })
        );

        it.effect.each(
            ['personal zone first', 'household zone first', 'series first', 'one by one', 'one by one, reversed'].flatMap(order =>
                ['budget_sinking_funds', 'budgets'].flatMap(edited =>
                    [true, false].map(isUploadedFirst => ({ order, edited, isUploadedFirst }))
                )
            )
        )(
            'keeps the series of an unshared budget private while $edited waits: $order, upload first: $isUploadedFirst',
            ({ order, edited, isUploadedFirst }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                    const { joint, budget } = yield* seedBudgetFixture;
                    const pull = (database: DB, deviceId: string) =>
                        Effect.forEach([PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE] as const, zone =>
                            pullZones(database, clouds[zone], deviceId, [zone])
                        );
                    const uploadTablet = Effect.map(
                        uploadDevice(deviceB, clouds),
                        () => void expect([...clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)]).not.toContain(SERIES_ID)
                    );

                    yield* addInsuranceFund(budget.id);
                    yield* shareEverything(testDb, joint.id, budget.id);
                    yield* uploadDevice(testDb, clouds);
                    expect([...clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)]).toContain(SERIES_ID);
                    yield* pull(deviceB, 'tablet');
                    yield* uploadDevice(deviceB, clouds);

                    yield* deviceB.$client.unsafe(`UPDATE ${edited} SET name = 'Edited offline'`);
                    yield* onShareDevice(
                        testDb,
                        Effect.flatMap(HouseholdShareService, service => service.unshareBudget(budget.id))
                    );
                    yield* uploadDevice(testDb, clouds);
                    yield* isUploadedFirst ? uploadTablet : Effect.void;

                    const [personal, household] = [clouds.personal, clouds.household].map(cloud => cloud.pull('tablet'));
                    const records = personal.flatMap(batch => batch.records);
                    const isSeries = (incoming: (typeof records)[number]) => openRecord(incoming).recordName === SERIES_ID;
                    const oneByOne = records.map(record => ({ records: [record], deletions: [] }));
                    const batches: Readonly<Record<string, readonly SyncApplyBatchInterface[]>> = {
                        'personal zone first': [...personal, ...household],
                        'household zone first': [...household, ...personal],
                        'series first': [
                            { records: records.filter(isSeries), deletions: [] },
                            { records: records.filter(record => !isSeries(record)), deletions: [] },
                            ...household
                        ],
                        'one by one': [...oneByOne, ...household],
                        'one by one, reversed': [...household, ...oneByOne].reverse()
                    };

                    for (const batch of batches[order]) {
                        yield* onShareDevice(
                            deviceB,
                            Effect.flatMap(SyncApplyService, service => service.apply(batch, true))
                        );
                        yield* uploadTablet;
                    }
                    yield* pull(testDb, 'phone');
                    yield* uploadDevice(testDb, clouds);
                    yield* pull(deviceB, 'tablet');
                    yield* uploadTablet;

                    for (const database of [testDb, deviceB]) {
                        expect(yield* queryRows(database, `SELECT sync_zone FROM recurring_series`)).toEqual([
                            { sync_zone: PERSONAL_SYNC_ZONE }
                        ]);
                        yield* expectLedgers(database);
                    }
                })
        );

        it.effect('does not share a private series when the last-synced copy of the budget is gone', () =>
            Effect.gen(function* () {
                const { clouds, budget } = yield* startBudgetShare;

                yield* testDb.$client.unsafe(`UPDATE sync_record SET payload = NULL`);
                yield* addInsuranceFund(budget.id);
                yield* uploadDevice(testDb, clouds);

                expect(yield* queryRows(testDb, `SELECT sync_zone FROM recurring_series`)).toEqual([{ sync_zone: PERSONAL_SYNC_ZONE }]);
            })
        );

        it.effect('moves the budget back to the personal set on unshare and removes it from the member', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, budget } = yield* startBudgetShare;
                yield* pullHousehold(deviceB, clouds, 'member');
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.unshareBudget(budget.id))
                );
                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(deviceB, clouds, 'member');

                expect(yield* countRows(deviceB, `budgets`)).toBe(0);
                expect(yield* countRows(deviceB, `budget_category_limits`)).toBe(0);
                expect(yield* queryRows(testDb, `SELECT sync_zone FROM budgets`)).toEqual([{ sync_zone: PERSONAL_SYNC_ZONE }]);
                expect(
                    yield* queryRows(
                        testDb,
                        `SELECT c.sync_zone AS zone FROM budget_category_limits l INNER JOIN categories c ON c.id = l.category_id`
                    )
                ).toEqual([{ zone: PERSONAL_SYNC_ZONE }]);
                yield* expectLedgers(testDb);
            })
        );
    });
});
