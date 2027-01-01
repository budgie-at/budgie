import {
    CategoryEntityTable,
    RuleActionTypeEnum,
    RuleConditionFieldEnum,
    RuleConditionMatchTypeEnum,
    RuleConditionOperatorEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { RuleEngineService, RuleService } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { RuleServicesLayer, testDb, testSeedService } from './context';

const createTitleRule = Effect.gen(function* () {
    const ruleService = yield* RuleService;
    const [category] = yield* testDb.select().from(CategoryEntityTable);

    yield* ruleService.create({
        enabled: true,
        conditionMatchType: RuleConditionMatchTypeEnum.ALL,
        conditions: [
            {
                field: RuleConditionFieldEnum.TITLE,
                operator: RuleConditionOperatorEnum.CONTAINS,
                value: 'SPAR',
                secondaryValue: null
            }
        ],
        actions: [{ type: RuleActionTypeEnum.SET_CATEGORY, categoryId: category.id, tagId: null, accountId: null }]
    });
});

const buildInput = (accountId: number) => ({
    type: TransactionTypeEnum.EXPENSE,
    title: 'LIDL',
    comment: '',
    externalId: null,
    operatedAt: new Date('2026-06-02T12:00:00.000Z'),
    toAccountId: null,
    fromAccountId: accountId,
    exchangeRate: 1,
    externalSource: null,
    updatedBy: null,
    amount: 10,
    tagIds: [],
    entries: [{ accountId, categoryId: null, mccCategoryId: null, type: TransactionEntryTypeEnum.CREDIT, amount: 10 }]
});

describe('rules engine batch delay', () => {
    it.effect('finishes a batch without matches without waiting on the clock', () =>
        Effect.gen(function* () {
            const ruleEngineService = yield* RuleEngineService;
            const account = yield* testSeedService.account();
            yield* createTitleRule;

            const fiber = yield* Effect.forkChild(ruleEngineService.applyRulesToTransactions([1], [buildInput(account.id)]));

            yield* fiber.pipe(Fiber.join, Effect.timeout('2 seconds'), TestClock.withLive);
        }).pipe(Effect.provide(RuleServicesLayer))
    );

    it.effect('pauses while it matches more payments than fit in one batch', () =>
        Effect.gen(function* () {
            const ruleEngineService = yield* RuleEngineService;
            const account = yield* testSeedService.account();
            yield* createTitleRule;
            const transactionIds = Arr.range(1, 101);

            const fiber = yield* Effect.forkChild(
                ruleEngineService.applyRulesToTransactions(
                    transactionIds,
                    transactionIds.map(() => buildInput(account.id))
                )
            );

            yield* Effect.sleep('200 millis').pipe(TestClock.withLive);
            expect(fiber.pollUnsafe()).toBeUndefined();

            yield* TestClock.adjust('1 millis');
            yield* fiber.pipe(Fiber.join, Effect.timeout('2 seconds'), TestClock.withLive);
        }).pipe(Effect.provide(RuleServicesLayer))
    );
});
