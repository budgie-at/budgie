import { BudgetCategoryLimitRepository } from '@budgie/budget';
import {
    AccountEntityTable,
    AccountRepository,
    DebtEventRepository,
    ExternalSourceEnum,
    LanguageEnum,
    RuleActionEntityTable,
    RuleActionTypeEnum,
    SyncRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    TransactionViewRepository
} from '@budgie/contracts';
import { RuleRepository } from '@budgie/rules';
import {
    AccountReissueMergeService,
    FileImportAccountService,
    isPrivatbankOwnCardTransferTitle,
    privatbankTransactionMapper
} from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { seed, testDb, TestLayer } from '../../harness';
import { buildOwnCardRow, seedOwnCard } from '../../harness/file-sync/privatbank-own-card-statement';
import { createFinanceBudget } from '../../harness/finance-query/create-finance-budget';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

const TRANSFER_LEG_CASES = [
    { name: 'equally distant legs, later one saved first', offsets: [60, -60], linkedLeg: null, expected: 0 },
    { name: 'equally distant legs, earlier one saved first', offsets: [-60, 60], linkedLeg: null, expected: 0 },
    { name: 'legs at the same time', offsets: [0, 0], linkedLeg: null, expected: 0 },
    { name: 'a nearer leg saved later', offsets: [60, -10], linkedLeg: null, expected: 1 },
    { name: 'a farther leg already linked', offsets: [-10, 60], linkedLeg: 1, expected: 1 }
];

const seedTransferLegs = Effect.fnUntraced(function* (legOffsetSeconds: readonly number[], linkedLeg: number | null) {
    const source = yield* seedOwnCard('5168000000001111');
    const target = yield* seedOwnCard('5168000000002222');
    const statementAt = new Date('2026-03-04T09:15:00.000Z');
    const statementRow = privatbankTransactionMapper(
        buildOwnCardRow('5168000000002222', 500, 'Переказ зі своєї картки 51*1111', statementAt)
    );
    const legIds = yield* Effect.forEach(legOffsetSeconds, (offsetSeconds, index) =>
        Effect.gen(function* () {
            const transfer = yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: new Date(statementAt.getTime() + offsetSeconds * 1000),
                sourceAccountId: source.id,
                sourceAmount: 500_000_000,
                sourceEntryExchangeRate: 1,
                targetAccountId: target.id,
                targetAmount: 500_000_000,
                toIban: null
            });

            yield* testDb
                .update(TransactionEntityTable)
                .set({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: `leg-${index}` })
                .where(eq(TransactionEntityTable.id, transfer.id));

            return transfer.id;
        })
    );
    const targetEntries = and(
        eq(TransactionEntryEntityTable.accountId, target.id),
        eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.DEBIT)
    );

    if (isDefined(linkedLeg)) {
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ externalId: statementRow.id })
            .where(and(targetEntries, eq(TransactionEntryEntityTable.transactionId, legIds[linkedLeg])));
    }

    const findLinkedLegs = Effect.map(testDb.select().from(TransactionEntryEntityTable).where(targetEntries), entries =>
        entries.filter(entry => entry.externalId === statementRow.id).map(entry => legIds.indexOf(entry.transactionId))
    );

    return { findLinkedLegs, statementAt, statementRow, target };
});

const inReversedScan = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.andThen(testDb.$client.unsafe('PRAGMA reverse_unordered_selects = ON'), effect).pipe(
        Effect.ensuring(Effect.ignore(testDb.$client.unsafe('PRAGMA reverse_unordered_selects = OFF')))
    );

describe('transaction/transaction-relation-order', () => {
    it.effect.each(TRANSFER_LEG_CASES)('links an imported statement row to one transfer leg: $name', ({ offsets, linkedLeg, expected }) =>
        Effect.gen(function* () {
            const fileImportAccountService = yield* FileImportAccountService;
            const { findLinkedLegs, statementRow, target } = yield* seedTransferLegs(offsets, linkedLeg);
            const claimed = yield* inReversedScan(
                fileImportAccountService.claimTransferLegDuplicates(
                    target.id,
                    { provider: ExternalSourceEnum.PRIVATBANK, hasTransferLegEvidence: isPrivatbankOwnCardTransferTitle },
                    [statementRow],
                    new Map()
                )
            );

            expect(claimed.size).toBe(1);
            expect(yield* findLinkedLegs).toEqual([expected]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(TRANSFER_LEG_CASES)('links a reissued card row to one transfer leg: $name', ({ offsets, linkedLeg, expected }) =>
        Effect.gen(function* () {
            const accountReissueMergeService = yield* AccountReissueMergeService;
            const { findLinkedLegs, statementAt, statementRow, target } = yield* seedTransferLegs(offsets, linkedLeg);

            yield* testDb.update(AccountEntityTable).set({ deletedAt: new Date() }).where(eq(AccountEntityTable.id, target.id));
            const reissuedCard = yield* seedOwnCard('5168000000002222');

            yield* seed.manualExpense({
                accountId: reissuedCard.id,
                amount: 500_000_000,
                operatedAt: statementAt,
                title: statementRow.description,
                externalId: statementRow.id,
                externalSource: ExternalSourceEnum.PRIVATBANK,
                type: TransactionTypeEnum.INCOME
            });

            expect(yield* inReversedScan(accountReissueMergeService.mergeArchivedDuplicates())).toBe(1);
            expect(yield* findLinkedLegs).toEqual([expected]);
        }).pipe(Effect.provide(TestLayer))
    );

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

            expect(yield* inReversedScan(readRows)).toEqual(rows);
        }).pipe(Effect.provide(TestLayer))
    );
});
