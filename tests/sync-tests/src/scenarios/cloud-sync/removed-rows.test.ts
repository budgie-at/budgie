import { BudgetProjectionService } from '@app/budget/service/budget-projection.service';
import { makeTestDbLayer } from '@budgie-at/test-kit';
import { BudgetPeriodCloseService, BudgetService, BudgetSinkingFundRepository } from '@budgie/budget';
import {
    convertFromMicroUnits,
    Db,
    LanguageEnum,
    RuleActionTypeEnum,
    RuleConditionFieldEnum,
    RuleConditionOperatorEnum,
    TransactionRepository
} from '@budgie/contracts';
import { CategoryService, TransactionService } from '@budgie/ledger';
import { RuleEngineService, RuleService } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { bootstrapDevices, expectOutboxesEmpty, settleDevices } from '../../harness/cloud/automation-harness';
import { queryRows } from '../../harness/cloud/share-harness';
import { testDb } from '../../harness/scenario/test-db';
import { seedFamilyBudget } from '../../harness/seed/seed-family-budget';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB } from '@budgie/contracts';

const services = Layer.mergeAll(
    RuleService.layer,
    RuleEngineService.layer,
    BudgetService.layer,
    BudgetSinkingFundRepository.layer,
    BudgetPeriodCloseService.layer,
    BudgetProjectionService.layer,
    CategoryService.layer,
    TransactionService.layer,
    TransactionRepository.layer
);
const NOW = new Date('2026-10-20T00:00:00Z');
const NO_TARGET = { categoryId: null, tagId: null, accountId: null };
const TARGETS = {
    [RuleActionTypeEnum.SET_CATEGORY]: ['categories', 'categoryId'],
    [RuleActionTypeEnum.ADD_TAG]: ['tags', 'tagId'],
    [RuleActionTypeEnum.CONVERT_TO_TRANSFER]: ['accounts', 'accountId']
} as const;
const { SET_CATEGORY, ADD_TAG, CONVERT_TO_TRANSFER } = RuleActionTypeEnum;
const FOOD = [SET_CATEGORY, 'Food'] as const;
const FUN = [SET_CATEGORY, 'Fun'] as const;
const BAR = [SET_CATEGORY, 'Bar'] as const;
const WORK = [ADD_TAG, 'Work'] as const;
const TRIP = [ADD_TAG, 'Trip'] as const;
const CASH = [CONVERT_TO_TRANSFER, 'Cash'] as const;
const CARD = [CONVERT_TO_TRANSFER, 'Card'] as const;

type RuleTarget = readonly [keyof typeof TARGETS, string];
type Services = Layer.Success<typeof services> | Db;

const on = <A, E>(database: DB, effect: Effect.Effect<A, E, Services>) =>
    effect.pipe(Effect.provideService(Db, database), Effect.provide(services));
const idOf = (database: DB, from: string) =>
    Effect.map(queryRows<{ readonly id: number }>(database, `SELECT id FROM ${from}`), ([{ id }]) => id);
const categoryId = (database: DB, title: string) => idOf(database, `categories WHERE title = '${title}'`);
const valuesOf = (database: DB, from: string) =>
    Effect.map(queryRows<{ readonly value: string }>(database, `SELECT ${from} ORDER BY 1`), rows => rows.map(({ value }) => value));

const saveRuleForm = (database: DB, targets: readonly RuleTarget[]) =>
    Effect.gen(function* () {
        const ruleId = yield* idOf(database, 'rules');
        const actions = yield* Effect.forEach(targets, ([type, title]) =>
            Effect.map(idOf(database, `${TARGETS[type][0]} WHERE title = '${title}'`), id => ({
                ...NO_TARGET,
                type,
                [TARGETS[type][1]]: id
            }))
        );
        const condition = { field: RuleConditionFieldEnum.TITLE, operator: RuleConditionOperatorEnum.CONTAINS, value: 'Coffee' };

        yield* on(
            database,
            Effect.flatMap(RuleService, service =>
                service.updateById(ruleId, { actions, conditions: [{ ...condition, secondaryValue: null }] })
            )
        );
    });
const readRule = (database: DB) =>
    valuesOf(
        database,
        `COALESCE(c.title, t.title, k.title) AS value FROM rule_actions a LEFT JOIN categories c ON c.id = a.category_id
        LEFT JOIN tags t ON t.id = a.tag_id LEFT JOIN accounts k ON k.id = a.account_id`
    );
const saveLimit = (database: DB, limitAmount: number | null, title = 'Food') =>
    Effect.gen(function* () {
        const budgetId = yield* idOf(database, 'budgets');
        const categoryLimits = limitAmount === null ? [] : [{ categoryId: yield* categoryId(database, title), limitAmount }];

        yield* on(
            database,
            Effect.flatMap(BudgetService, service => service.updateBudget(budgetId, { categoryLimits }))
        );
    });
const onFund = (
    database: DB,
    change: (repository: BudgetSinkingFundRepository['Service'], id: number) => Effect.Effect<unknown, unknown, Db>
) =>
    Effect.flatMap(idOf(database, 'budget_sinking_funds'), id =>
        on(
            database,
            Effect.flatMap(BudgetSinkingFundRepository, repository => change(repository, id))
        )
    );
const readLimits = (database: DB) =>
    valuesOf(database, `CAST(limit_amount AS TEXT) AS value FROM budget_category_limits WHERE deleted_at IS NULL`);
const readFunds = (database: DB) => valuesOf(database, `name AS value FROM budget_sinking_funds WHERE deleted_at IS NULL`);

const saveTags = (database: DB, titles: readonly string[]) =>
    Effect.gen(function* () {
        const id = yield* idOf(database, 'transactions');
        const tagIds = yield* Effect.forEach(titles, title => idOf(database, `tags WHERE title = '${title}'`));

        yield* on(
            database,
            Effect.gen(function* () {
                const repository = yield* TransactionRepository;
                const service = yield* TransactionService;
                const { entries, ...transaction } = yield* Effect.fromNullishOr(yield* repository.getByIdWithEntries(id));

                yield* service.updateById(id, {
                    ...transaction,
                    tagIds,
                    entries: entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount) }))
                });
            })
        );
    });
const readTags = (database: DB) => valuesOf(database, `t.title AS value FROM transaction_tags x INNER JOIN tags t ON t.id = x.tag_id`);

const startDevices = Effect.gen(function* () {
    const { deviceB, cloud } = yield* bootstrapDevices(seed =>
        Effect.gen(function* () {
            for (const title of ['Food', 'Fun', 'Bar']) {
                yield* seed.category(title);
            }
            for (const title of ['Work', 'Trip']) {
                yield* seed.tag(title);
            }
            yield* seed.account({ title: 'Card' });
            const { id: accountId } = yield* seed.account({ title: 'Cash' });

            yield* seed.bankPairExpense({ externalId: 'coffee', operatedAt: NOW }, { accountId, amount: 10, mccCategoryId: null });
            const food = yield* categoryId(testDb, 'Food');
            const { id: budgetId } = yield* seedFamilyBudget;

            yield* seedTitleRule('Coffee', { type: SET_CATEGORY, categoryId: food, accountId: null });
            yield* saveLimit(testDb, 10);
            yield* on(
                testDb,
                Effect.flatMap(BudgetSinkingFundRepository, repository =>
                    repository.create({
                        budgetId,
                        categoryId: food,
                        name: 'Trip fund',
                        targetAmount: 100,
                        dueAt: NOW,
                        repeatEveryMonths: null
                    })
                )
            );
        })
    );
    const settle = Effect.andThen(settleDevices(testDb, deviceB, cloud), expectOutboxesEmpty(deviceB));

    cloud.isStrict = true;
    yield* settle;

    return { deviceB, settle };
});

describe('cloud-sync/removed-rows', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect.each<{
            readonly before: RuleTarget[];
            readonly phone: RuleTarget[];
            readonly tablet: RuleTarget[];
            readonly result: string[];
        }>([
            { before: [FOOD], phone: [FUN], tablet: [BAR], result: ['Bar'] },
            { before: [FOOD], phone: [BAR], tablet: [FOOD], result: ['Bar'] },
            { before: [FOOD], phone: [FOOD], tablet: [BAR], result: ['Bar'] },
            { before: [FOOD], phone: [FUN], tablet: [WORK], result: ['Fun', 'Work'] },
            { before: [FOOD], phone: [FUN], tablet: [CASH], result: ['Cash', 'Fun'] },
            { before: [FOOD], phone: [CASH], tablet: [BAR], result: ['Cash'] },
            { before: [CASH], phone: [CARD], tablet: [BAR], result: ['Bar', 'Card'] },
            { before: [WORK], phone: [TRIP], tablet: [WORK, BAR], result: ['Bar', 'Trip'] },
            { before: [FOOD, WORK], phone: [WORK], tablet: [FOOD], result: ['Work'] },
            { before: [FOOD, WORK], phone: [FUN, WORK], tablet: [FOOD, WORK, TRIP], result: ['Fun', 'Trip', 'Work'] },
            { before: [FOOD, WORK], phone: [FOOD, WORK], tablet: [FOOD, WORK, TRIP], result: ['Food', 'Trip', 'Work'] }
        ])(
            'leaves one action of a kind when both devices save the rule $before as $phone and $tablet',
            ({ before, phone, tablet, result }) =>
                Effect.gen(function* () {
                    const { deviceB, settle } = yield* startDevices;

                    yield* saveRuleForm(testDb, before);
                    yield* settle;
                    yield* saveRuleForm(testDb, phone);
                    yield* saveRuleForm(deviceB, tablet);
                    yield* settle;

                    expect([yield* readRule(testDb), yield* readRule(deviceB)]).toEqual([result, result]);
                })
        );

        it.effect.each([true, false])(
            'keeps a limit and a fund deleted when the other device edits them, deleted on the phone: %s',
            isPhone =>
                Effect.gen(function* () {
                    const { deviceB, settle } = yield* startDevices;
                    const [deletes, edits] = isPhone ? [testDb, deviceB] : [deviceB, testDb];

                    yield* saveLimit(deletes, null);
                    yield* onFund(deletes, (repository, id) => repository.delete(id));
                    yield* saveLimit(edits, 25);
                    yield* onFund(edits, (repository, id) => repository.update(id, { name: 'Edited' }));
                    yield* settle;

                    for (const database of [testDb, deviceB]) {
                        expect([yield* readLimits(database), yield* readFunds(database)]).toEqual([[], []]);
                    }
                })
        );

        it.effect('keeps a tag removed when the other device saves the transaction again', () =>
            Effect.gen(function* () {
                const { deviceB, settle } = yield* startDevices;

                yield* saveTags(testDb, ['Work', 'Trip']);
                yield* settle;
                yield* saveTags(testDb, ['Work']);
                yield* saveTags(deviceB, ['Work', 'Trip']);
                yield* settle;

                expect([yield* readTags(testDb), yield* readTags(deviceB)]).toEqual([['Work'], ['Work']]);
            })
        );

        it.effect('opens and saves a rule without actions and a budget without limits and funds', () =>
            Effect.gen(function* () {
                const { deviceB, settle } = yield* startDevices;
                const food = yield* categoryId(testDb, 'Food');

                yield* on(
                    testDb,
                    Effect.flatMap(CategoryService, service => service.deleteById(food))
                );
                yield* saveLimit(deviceB, 25);
                yield* onFund(deviceB, (repository, id) => repository.update(id, { name: 'Edited' }));
                yield* settle;

                for (const database of [testDb, deviceB]) {
                    const ruleId = yield* idOf(database, 'rules');

                    const result = yield* on(
                        database,
                        Effect.flatMap(RuleEngineService, service => service.applyRuleToMatchingTransactions(ruleId))
                    );

                    expect([yield* readRule(database), yield* readLimits(database), yield* readFunds(database)]).toEqual([[], [], []]);
                    expect(result).toEqual({ applied: 0, failed: 0, total: 0 });
                    yield* on(
                        database,
                        Effect.flatMap(BudgetProjectionService, service => service.projectActiveMainWidget(LanguageEnum.EN))
                    );
                    yield* on(
                        database,
                        Effect.flatMap(BudgetPeriodCloseService, service => service.closeDuePeriods(NOW))
                    );
                }
                yield* saveRuleForm(deviceB, [BAR]);
                yield* saveLimit(deviceB, 30, 'Fun');
                yield* settle;

                expect([yield* readRule(testDb), yield* readLimits(testDb)]).toEqual([['Bar'], ['30']]);
            })
        );
    });
});
