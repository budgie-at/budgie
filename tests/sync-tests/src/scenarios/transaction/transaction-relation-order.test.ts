import { BudgetCategoryLimitRepository } from '@budgie/budget';
import {
    AccountRepository,
    DebtEventRepository,
    ExternalSourceEnum,
    LanguageEnum,
    RuleActionEntityTable,
    RuleActionTypeEnum,
    SyncRepository,
    TransactionRepository,
    TransactionViewRepository
} from '@budgie/contracts';
import { RuleRepository } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { seed, testDb, TestLayer } from '../../harness';
import { createFinanceBudget } from '../../harness/finance-query/create-finance-budget';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

describe('transaction/transaction-relation-order', () => {
    it.effect('reads an open transaction the same way after planner statistics are refreshed', () =>
        Effect.gen(function* () {
            const transactionViewRepository = yield* TransactionViewRepository;
            const account = yield* seed.account();
            const transaction = yield* seed.manualExpense({
                accountId: account.id,
                amount: 42_000_000,
                operatedAt: new Date('2026-03-10T12:00:00.000Z')
            });
            const firstTag = yield* seed.tag('First');
            const secondTag = yield* seed.tag('Second');

            yield* seed.transactionTag(transaction.id, secondTag.id);
            yield* seed.transactionTag(transaction.id, firstTag.id);

            const opened = yield* transactionViewRepository.getById(transaction.id, LanguageEnum.EN);

            expect(opened?.transactionTags.map(({ tagId }) => tagId)).toEqual([firstTag.id, secondTag.id]);

            yield* testDb.$client.unsafe('PRAGMA optimize');

            expect(yield* transactionViewRepository.getById(transaction.id, LanguageEnum.EN)).toEqual(opened);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reads saved rows in the same order whichever way SQLite scans them', () =>
        Effect.gen(function* () {
            const accountRepository = yield* AccountRepository;
            const budgetCategoryLimitRepository = yield* BudgetCategoryLimitRepository;
            const debtEventRepository = yield* DebtEventRepository;
            const ruleRepository = yield* RuleRepository;
            const syncRepository = yield* SyncRepository;
            const transactionRepository = yield* TransactionRepository;
            const [firstAccount, secondAccount] = yield* Effect.forEach([1, 2], () => seed.account());
            const [firstCategory, secondCategory] = yield* Effect.forEach(['First', 'Second'], title => seed.category(title));
            const [transaction, secondTransaction] = yield* Effect.forEach([1, 2], () =>
                seed.manualExpense({
                    accountId: firstAccount.id,
                    amount: 3_000_000,
                    operatedAt: new Date('2026-03-10T12:00:00.000Z'),
                    entries: [
                        { amount: 1_000_000, categoryId: firstCategory.id },
                        { amount: 2_000_000, categoryId: secondCategory.id }
                    ]
                })
            );
            const budget = yield* createFinanceBudget(1, {
                categoryLimits: [firstCategory, secondCategory].map(({ id }) => ({ categoryId: id, limitAmount: 1_000_000 }))
            });

            yield* Effect.forEach([firstAccount, secondAccount], ({ id }) => seed.sync({ accountId: id }));
            yield* Effect.forEach([transaction, secondTransaction], ({ id }) => seed.debtEvent(id, secondAccount.id, 1_000_000));
            const rule = yield* seedTitleRule('Two actions', {
                type: RuleActionTypeEnum.SET_CATEGORY,
                categoryId: firstCategory.id,
                accountId: null
            });

            yield* testDb
                .insert(RuleActionEntityTable)
                .values({ ruleId: rule.id, type: RuleActionTypeEnum.SET_CATEGORY, categoryId: secondCategory.id });

            const readRows = Effect.all({
                accounts: accountRepository.getAll,
                budgetLimits: budgetCategoryLimitRepository.getByBudget(budget.id),
                debtEvents: debtEventRepository.findByAccountId(secondAccount.id),
                entries: Effect.map(transactionRepository.getByIdWithEntries(transaction.id), found => found?.entries ?? []),
                ruleActions: Effect.map(ruleRepository.findEnabledWithRelations, rules => rules.flatMap(({ actions }) => actions)),
                syncs: syncRepository.getEnabledByProvider(ExternalSourceEnum.MONOBANK)
            });
            const rows = yield* readRows;

            Object.values(rows).forEach(list => {
                expect(list.length).toBeGreaterThan(1);
            });

            yield* testDb.$client.unsafe('PRAGMA reverse_unordered_selects = ON');

            expect(
                yield* readRows.pipe(Effect.ensuring(Effect.ignore(testDb.$client.unsafe('PRAGMA reverse_unordered_selects = OFF'))))
            ).toEqual(rows);
        }).pipe(Effect.provide(TestLayer))
    );
});
