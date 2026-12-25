import { TestSeedService } from '@budgie-at/test-kit';
import { BudgetRepository, computeSpent } from '@budgie/budget';
import { HouseholdShareStateEnum, SyncUploadService, SyncOutboxRepository, HouseholdShareService } from '@budgie/cloud-sync';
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
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB } from '@budgie/contracts';

const PERIOD_START = new Date('2026-10-01T00:00:00Z');
const NEXT_PERIOD_START = new Date('2026-11-01T00:00:00Z');
const GROCERIES_ID = 11;
const SHARED_SPENT = 5_000_000;
const PRIVATE_SPENT = 1_000_000;

const readSharedSpent = (database: DB, budgetSyncZone: string) =>
    Effect.flatMap(BudgetRepository, repository =>
        repository.findBudgetSpentEntries(PERIOD_START, NEXT_PERIOD_START, 1, budgetSyncZone)
    ).pipe(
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
                expect(yield* readSharedSpent(testDb, HOUSEHOLD_SYNC_ZONE)).toBe(SHARED_SPENT);
                expect(yield* readSharedSpent(deviceB, HOUSEHOLD_SYNC_ZONE)).toBe(SHARED_SPENT);
                expect(yield* readSharedSpent(testDb, PERSONAL_SYNC_ZONE)).toBe(SHARED_SPENT + PRIVATE_SPENT);
                expect(yield* readSharedSpent(deviceB, PERSONAL_SYNC_ZONE)).toBe(0);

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
                    expect(yield* readSharedSpent(database, HOUSEHOLD_SYNC_ZONE)).toBe(SHARED_SPENT + 2_000_000);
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

        it.effect('keeps one limit when a private category repeats a household one', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, budget } = yield* startBudgetShare;
                const seed = new TestSeedService(testDb);
                const { id: categoryId } = yield* seed.category('Custom');

                yield* testDb.insert(BudgetCategoryLimitEntityTable).values({ budgetId: budget.id, categoryId, limitAmount: 20_000_000 });
                yield* uploadDevice(testDb, clouds);
                yield* testDb.insert(BudgetCategoryLimitEntityTable).values({ budgetId: budget.id, categoryId, limitAmount: 25_000_000 });
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member'));

                for (const database of [testDb, deviceB]) {
                    expect(yield* queryRows(database, `SELECT limit_amount FROM budget_category_limits ORDER BY 1`)).toEqual([
                        { limit_amount: 25_000_000 },
                        { limit_amount: 30_000_000 }
                    ]);
                    expect(yield* countRows(database, `sync_pending`)).toBe(0);
                    expect(yield* countRows(database, `sync_outbox`)).toBe(0);
                }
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

        it.effect('uploads nothing when a shared budget arrived before its built-in category', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startBudgetShare;

                yield* pullZones(deviceB, clouds.household, 'member', [HOUSEHOLD_SYNC_ZONE], { chunkSize: 1, order: 'reverse' });
                yield* reconcileDevice(deviceB);

                expect(yield* readOutboxRows(deviceB)).toEqual([]);
                expect(
                    yield* queryRows(
                        deviceB,
                        `SELECT c.sync_zone FROM budget_category_limits l INNER JOIN categories c ON c.id = l.category_id`
                    )
                ).toEqual([{ sync_zone: HOUSEHOLD_SYNC_ZONE }]);
            })
        );

        it.effect('does not share a series again when only the series of an unshared budget has arrived', () =>
            Effect.gen(function* () {
                const { clouds } = yield* startBudgetShare;

                yield* testDb.$client.unsafe(
                    `INSERT INTO recurring_series (sync_id, sync_zone, merchant_key, kind, period_days, amount, status, user_state, title, last_seen_at)
                    VALUES ('series', ?, 'insurance', 'EXPENSE', 30, 1000000, 'ACTIVE', 'CONFIRMED', 'Insurance', 0)`,
                    [HOUSEHOLD_SYNC_ZONE]
                );
                yield* testDb.$client.unsafe(
                    `INSERT INTO budget_sinking_funds (sync_id, budget_id, category_id, name, target_amount, due_at, recurring_series_id)
                    SELECT 'fund', l.budget_id, l.category_id, 'Insurance', 12000000, 0, s.id FROM budget_category_limits l, recurring_series s`
                );
                yield* uploadDevice(testDb, clouds);
                yield* testDb.$client.unsafe(`UPDATE recurring_series SET sync_zone = ?`, [PERSONAL_SYNC_ZONE]);
                yield* testDb.$client.unsafe(`DELETE FROM sync_outbox`);
                yield* testDb.$client.unsafe(`UPDATE budgets SET name = 'Edited offline'`);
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
