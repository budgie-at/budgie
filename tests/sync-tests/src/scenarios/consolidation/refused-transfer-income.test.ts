import { CategorizeInboxLabelKindEnum, CategorizeInboxService, TransactionCategorizeInboxRepository } from '@budgie/categorization';
import { ConsolidationCoordinatorService } from '@budgie/consolidation';
import {
    AccountEntityTable,
    AccountTypeEnum,
    CategorySourceEnum,
    CategoryEntityTable,
    convertFromMicroUnits,
    AccountDebtTypeEnum,
    DEFAULT_TRANSACTION_FILTER,
    ExternalSourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    PRECISION,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    RuleActionTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionRejectedGroupEntityTable,
    TransactionRepository,
    TransactionTypeEnum,
    TransactionUpdatedByEnum,
    UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID,
    YieldKindEnum
} from '@budgie/contracts';
import {
    AccountArchiveService,
    AccountBalanceIncrementalService,
    LedgerWorkload,
    TransactionDebtSettlementService,
    TransactionService,
    TransactionTransferService,
    TransferConsolidationService
} from '@budgie/ledger';
import { RecurringService } from '@budgie/recurring';
import { RuleEngineService } from '@budgie/rules';
import { BankInterestDetectorService, OwnTransferRepairService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { fetchAccountBalance, seed, seedBankPair, testDb, TestLayer, testQueryService } from '../../harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { ConsolidationScanScopeInterface } from '@budgie/contracts';

const AMOUNT = 10 * PRECISION;
const OPERATED_AT = new Date('2027-05-20T10:00:00Z');
const START = new Date('2027-02-01T00:00:00Z');
const BEFORE_START = new Date('2026-12-20T10:00:00Z');
const MINUTE = 60_000;
const WALLET_IBAN = 'UA903052990000026001234567890';

const consolidate = Effect.fnUntraced(function* (scope: ConsolidationScanScopeInterface | null = null) {
    yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);
    yield* (yield* TransferConsolidationService).consolidate(scope);
});

const countPreview = Effect.flatMap(ConsolidationCoordinatorService, coordinator =>
    coordinator.countExistingTransferIncomeDuplicateRepairCandidates()
);

const parentIdOf = (id: number) => Effect.map(testQueryService.findTransactionById(id), row => row.consolidationParentTransactionId);

const expectMerged = Effect.fnUntraced(function* (incomeId: number, transferId: number) {
    const mergedId = yield* parentIdOf(transferId);

    expect(isDefined(mergedId)).toBe(true);
    expect(yield* parentIdOf(incomeId)).toBe(mergedId);
});

const consolidateAndExpectUnmerged = Effect.fnUntraced(function* (ids: readonly number[], accountId: number, balance: number) {
    yield* consolidate();

    expect(yield* Effect.forEach(ids, parentIdOf)).toEqual(ids.map(() => null));
    expect(yield* fetchAccountBalance(accountId)).toBe(balance);
});

const setAmountByUser = Effect.fnUntraced(function* (id: number, amount: number) {
    const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);
    yield* (yield* TransactionService).updateById(id, {
        entries: entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(amount) })),
        tagIds: []
    });
});

const convertIncomeByUser = (id: number, accountId: number) =>
    Effect.flatMap(TransactionTransferService, service =>
        service.convertIncomeToTransfer({ id, accountId, customExchangeRate: 0, feeEntries: [] })
    );

const deleteByUser = (id: number) => Effect.flatMap(TransactionService, service => service.deleteById(id));

const separateByUser = Effect.fnUntraced(function* (incomeId: number) {
    yield* (yield* TransactionService).revertConsolidationByUser((yield* parentIdOf(incomeId)) ?? 0);
});

const onArchiveService = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
        Effect.provide(
            AccountArchiveService.layer.pipe(
                Layer.provide(Layer.succeed(LedgerWorkload, LedgerWorkload.of({ runForeground: task => task })))
            )
        )
    );

const markExternal = (accountId: number) =>
    onArchiveService(Effect.flatMap(AccountArchiveService, service => service.markExternalById(accountId)));

const archive = (accountId: number) => onArchiveService(Effect.flatMap(AccountArchiveService, service => service.archiveById(accountId)));

const seedAccountsAt = Effect.fnUntraced(function* (start: Date) {
    const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
    const card = yield* seed.account({ title: 'Card' });
    const savings = yield* seed.bankSyncAccount('Savings', ExternalSourceEnum.MONOBANK, null);
    const at = (externalId: string | null, minutes: number) => ({
        externalId,
        operatedAt: new Date(start.getTime() + minutes * MINUTE)
    });
    const side = (accountId: number, toIban: string | null = null) => ({ accountId, amount: AMOUNT, mccCategoryId, toIban });
    const income = (externalId: string | null, minutes: number, toIban: string | null = null, accountId = savings.id) =>
        seedBankPair.income(at(externalId, minutes), side(accountId, toIban));
    const expense = (externalId: string, minutes: number, accountId: number = card.id) =>
        seedBankPair.expense(at(externalId, minutes), side(accountId));
    const transfer = Effect.fnUntraced(function* (externalId: string, minutes: number, accountId: number = savings.id) {
        const converted = yield* expense(externalId, minutes);
        yield* (yield* TransactionTransferService).convertExpenseToTransfer({
            id: converted.id,
            accountId,
            customExchangeRate: 0,
            feeEntries: []
        });

        return converted;
    });

    const manualTransfer = Effect.fnUntraced(function* (minutes: number) {
        yield* seed.directTransfer({
            exchangeRate: 1,
            operatedAt: new Date(start.getTime() + minutes * MINUTE),
            sourceAccountId: card.id,
            sourceAmount: AMOUNT,
            sourceEntryExchangeRate: 1,
            targetAccountId: savings.id,
            targetAmount: AMOUNT,
            title: 'manual',
            toIban: null
        });

        return yield* expense('bank-expense', minutes);
    });
    const plainIncome = (externalId: string, minutes: number) =>
        seedBankPair.income(at(externalId, minutes), { accountId: savings.id, amount: AMOUNT });

    return { card, expense, income, manualTransfer, plainIncome, savings, transfer };
});

const seedAccounts = seedAccountsAt(OPERATED_AT);

const stampByUser = (id: number) =>
    testDb.update(TransactionEntityTable).set({ updatedBy: TransactionUpdatedByEnum.USER }).where(eq(TransactionEntityTable.id, id));

const seedRefusedAndNext = Effect.gen(function* () {
    const seeded = yield* seedAccounts;
    const refused = yield* seeded.transfer('refused', 0);
    const next = yield* seeded.transfer('next', 3);
    yield* stampByUser(refused.id);

    return { ...seeded, next, refused };
});

const seedDeletedIncome = Effect.fnUntraced(function* (minutes: number) {
    const seeded = yield* seedRefusedAndNext;
    const own = yield* seeded.income('own', minutes);
    yield* (yield* TransactionService).deleteById(own.id);

    return seeded;
});

type SeededAccounts = Effect.Success<typeof seedAccounts>;

const minutesOf = (id: number) =>
    Effect.map(testQueryService.findTransactionById(id), row => (row.operatedAt.getTime() - OPERATED_AT.getTime()) / MINUTE);

const categorizeByAi = Effect.fnUntraced(function* (id: number) {
    yield* (yield* TransactionCategorizeInboxRepository).updateUncategorizedCategoryByTransactionIds(
        [id],
        yield* findCategoryId,
        CategorySourceEnum.AI
    );
});

const findCategoryId = Effect.map(testDb.select().from(CategoryEntityTable).limit(1), ([category]) => category.id);

const returnFromExternalAccount = Effect.fnUntraced(function* (id: number, { savings }: SeededAccounts, hoursSinceImport: number) {
    const wallet = yield* seed.account({ title: 'Former wallet' });
    const { createdAt, externalId, operatedAt } = yield* testQueryService.findTransactionById(id);
    const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
    yield* convertIncomeByUser(id, wallet.id);
    yield* testDb
        .update(TransactionEntityTable)
        .set({ createdAt: new Date(createdAt.getTime() - hoursSinceImport * 60 * MINUTE) })
        .where(eq(TransactionEntityTable.id, id));
    yield* markExternal(wallet.id);
    yield* (yield* TransactionService).bulkUpdateImported([
        {
            type: TransactionTypeEnum.INCOME,
            title: 'Bank income',
            comment: '',
            externalId,
            updatedBy: null,
            amount: 0,
            operatedAt,
            fromAccountId: null,
            toAccountId: savings.id,
            exchangeRate: 1,
            externalSource: ExternalSourceEnum.MONOBANK,
            tagIds: [],
            entries: [
                {
                    accountId: savings.id,
                    type: TransactionEntryTypeEnum.DEBIT,
                    amount: convertFromMicroUnits(AMOUNT),
                    categoryId: null,
                    mccCategoryId,
                    externalId,
                    exchangeRate: 1,
                    toIban: null
                }
            ]
        }
    ]);
    const [{ entries, type }] = yield* (yield* TransactionRepository).findByIds([id]);
    expect([type, entries.map(entry => entry.mccCategoryId)]).toEqual([TransactionTypeEnum.INCOME, [mccCategoryId]]);
});

const separateFromConvertedExpense = Effect.fnUntraced(function* (id: number, minutes: number, { expense }: SeededAccounts) {
    const wallet = yield* seed.account({ title: 'Wallet' });
    const secondCard = yield* seed.account({ title: 'Second card' });
    const partner = yield* expense('partner', minutes, secondCard.id);
    yield* consolidate();
    yield* expectMerged(id, partner.id);
    yield* separateByUser(id);
    yield* (yield* TransactionTransferService).convertExpenseToTransfer({
        id: partner.id,
        accountId: wallet.id,
        customExchangeRate: 0,
        feeEntries: []
    });
});

const removeWhatOldVersionsDidNotStore = Effect.gen(function* () {
    const transferIds = testDb
        .select({ id: TransactionEntityTable.id })
        .from(TransactionEntityTable)
        .where(eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER));
    yield* testDb
        .update(TransactionEntryEntityTable)
        .set({ externalId: null })
        .where(inArray(TransactionEntryEntityTable.transactionId, transferIds));
    yield* testDb.delete(TransactionRejectedGroupEntityTable);
});

const VERSIONS = [
    { version: 'an old version before the start date', start: BEFORE_START, finish: removeWhatOldVersionsDidNotStore },
    { version: 'this version before the start date', start: BEFORE_START, finish: Effect.void },
    { version: 'this version after the start date', start: OPERATED_AT, finish: Effect.void }
];

const UNMARKED_BY_OLD_VERSIONS = [
    {
        name: 'converted the own income of the next transfer',
        balance: 4 * AMOUNT,
        change: Effect.fnUntraced(function* (_: number, { card, income, transfer }: SeededAccounts) {
            yield* convertIncomeByUser((yield* income('own', 3)).id, card.id);
            yield* transfer('next', 3);
        })
    },
    {
        name: 'converted another income',
        balance: 3 * AMOUNT,
        change: Effect.fnUntraced(function* (_: number, { income }: SeededAccounts) {
            const wallet = yield* seed.account({ title: 'Wallet' });
            yield* convertIncomeByUser((yield* income('converted', 3)).id, wallet.id);
        })
    },
    {
        name: 'separated it from its bank expense and converted the expense',
        balance: 3 * AMOUNT,
        change: Effect.fnUntraced(function* (id: number, seeded: SeededAccounts) {
            yield* separateFromConvertedExpense(id, 1, seeded);
            yield* seeded.transfer('next', 3);
        })
    }
];

const INCOME_CHANGES = [
    {
        name: 'converted by the user from an account that is now external, and sent again by the bank',
        change: (id: number, seeded: SeededAccounts) => returnFromExternalAccount(id, seeded, 1)
    },
    {
        name: 'converted from an account that a device with a slow clock marked as external, and sent again by the bank',
        change: (id: number, seeded: SeededAccounts) => returnFromExternalAccount(id, seeded, -1)
    },
    { name: 'edited by the user', change: (id: number) => setAmountByUser(id, AMOUNT) },
    {
        name: 'categorized in the inbox',
        change: Effect.fnUntraced(function* (id: number) {
            const labelId = yield* findCategoryId;
            const inboxRows = yield* (yield* TransactionCategorizeInboxRepository).findUncategorizedRows(DEFAULT_TRANSACTION_FILTER);
            const rows = inboxRows.filter(row => row.transactionId === id);
            expect(rows).toHaveLength(1);
            yield* (yield* CategorizeInboxService).assign(CategorizeInboxLabelKindEnum.CATEGORY, [
                { key: 'income', displayTitle: 'Income', rows, ruleConditionValue: '', labelId }
            ]);
        })
    },
    {
        name: 'categorized by a rule',
        change: Effect.fnUntraced(function* (id: number) {
            const rule = yield* seedTitleRule('INCOME', {
                type: RuleActionTypeEnum.SET_CATEGORY,
                categoryId: yield* findCategoryId,
                accountId: null
            });
            yield* (yield* RuleEngineService).applyRuleToMatchingTransactions(rule.id);
            expect((yield* (yield* TransactionRepository).findByIds([id]))[0].entries[0].categorySource).toBe(CategorySourceEnum.RULE);
        })
    },
    {
        name: 'attached to a debt',
        change: Effect.fnUntraced(function* (id: number) {
            const debt = yield* seed.account({ title: 'Debt', type: AccountTypeEnum.DEBT });
            yield* (yield* TransactionDebtSettlementService).attach({ transactionId: id, debtAccountId: debt.id });
        })
    },
    {
        name: 'merged with a receipt',
        change: Effect.fnUntraced(function* (id: number, { savings }: SeededAccounts) {
            const income = yield* testQueryService.findTransactionById(id);
            const receipt = yield* (yield* TransactionService).createInternal({
                type: TransactionTypeEnum.INCOME,
                title: 'Receipt',
                comment: '',
                externalId: null,
                updatedBy: null,
                amount: 0,
                operatedAt: new Date(income.operatedAt.getTime() - 24 * 60 * MINUTE),
                fromAccountId: null,
                toAccountId: savings.id,
                exchangeRate: 1,
                externalSource: ExternalSourceEnum.RECEIPT,
                tagIds: [],
                entries: [
                    {
                        accountId: savings.id,
                        type: TransactionEntryTypeEnum.DEBIT,
                        amount: convertFromMicroUnits(AMOUNT),
                        categoryId: null,
                        mccCategoryId: null
                    }
                ]
            });
            yield* consolidate();
            expect(yield* parentIdOf(receipt.id)).toBe(id);
        })
    },
    {
        name: 'separated by the user',
        change: Effect.fnUntraced(function* (id: number, { manualTransfer, transfer }: SeededAccounts) {
            const minutes = yield* minutesOf(id);
            const isPlain = !isDefined((yield* (yield* TransactionRepository).findByIds([id]))[0].entries[0].mccCategoryId);
            yield* isPlain ? manualTransfer(minutes) : transfer('separated', minutes);
            yield* consolidate();
            expect(isDefined(yield* parentIdOf(id))).toBe(true);
            yield* separateByUser(id);
        })
    },
    {
        name: 'separated from its bank expense, which the user then converted',
        change: Effect.fnUntraced(function* (id: number, seeded: SeededAccounts) {
            yield* separateFromConvertedExpense(id, yield* minutesOf(id), seeded);
        })
    },
    {
        name: 'separated from a refund',
        change: Effect.fnUntraced(function* (id: number, { expense, savings }: SeededAccounts) {
            const purchase = yield* expense('purchase', -24 * 60, savings.id);
            yield* Effect.forEach([purchase.id, id], refundId => seed.updateTransaction(refundId, { title: 'Card Service' }));
            yield* consolidate();
            expect(yield* parentIdOf(id)).toBe(purchase.id);
            yield* separateByUser(id);
        })
    },
    {
        name: 'attached to an installment debt',
        change: Effect.fnUntraced(function* (id: number) {
            const debt = yield* seed.account({ title: 'Debt', type: AccountTypeEnum.DEBT, debtType: AccountDebtTypeEnum.INSTALLMENT });
            yield* (yield* TransactionDebtSettlementService).attach({ transactionId: id, debtAccountId: debt.id });
        })
    },
    {
        name: 'detected as interest',
        change: Effect.fnUntraced(function* (id: number) {
            yield* seed.updateTransaction(id, { title: 'Deposit interest' });
            yield* categorizeByAi(id);
            yield* Effect.flatMap(BankInterestDetectorService, detector => detector.tag(null)).pipe(
                Effect.provide(BankInterestDetectorService.layer)
            );
            expect((yield* testQueryService.findTransactionById(id)).yieldKind).toBe(YieldKindEnum.INTEREST);
        })
    },
    {
        name: 'added to a recurring series',
        change: Effect.fnUntraced(function* (id: number, { savings }: SeededAccounts) {
            yield* Effect.gen(function* () {
                const recurringService = yield* RecurringService;
                const series = yield* recurringService.createManual({
                    title: 'Salary',
                    kind: RecurringSeriesKindEnum.INCOME,
                    amount: AMOUNT,
                    instrumentId: savings.instrumentId,
                    cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                    cadenceInterval: 1,
                    anchorDate: OPERATED_AT
                });
                yield* recurringService.addTransaction(series.id, id);
            }).pipe(Effect.provide(RecurringService.layer));
        })
    },
    { name: 'titled as a refund by the bank', change: (id: number) => seed.updateTransaction(id, { title: 'Скасування. Переказ' }) }
];

const OWN_INCOME_CHANGES = [
    { name: 'given another amount by the user', change: (id: number) => setAmountByUser(id, AMOUNT / 2) },
    {
        name: 'split into two parts by the user',
        change: Effect.fnUntraced(function* (id: number) {
            const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);
            const half = { ...entries[0], amount: convertFromMicroUnits(AMOUNT / 2), externalId: null };
            yield* (yield* TransactionService).updateById(id, { entries: [half, half], tagIds: [] });
        })
    },
    {
        name: 'edited and then converted to a transfer by the user',
        change: Effect.fnUntraced(function* (id: number, { card }: SeededAccounts) {
            yield* setAmountByUser(id, AMOUNT);
            yield* convertIncomeByUser(id, card.id);
        })
    },
    {
        name: 'paired with a bank expense from another day',
        change: Effect.fnUntraced(function* (id: number, { transfer }: SeededAccounts) {
            const untracked = yield* seed.account({
                title: 'Untracked',
                externalId: UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID,
                isActive: false
            });
            const partner = yield* transfer('partner', -2 * 24 * 60, untracked.id);
            yield* seed.updateTransaction(partner.id, { externalSource: ExternalSourceEnum.ENABLE_BANKING });
            yield* convertIncomeByUser(id, untracked.id);
            yield* (yield* OwnTransferRepairService).repair();
            yield* expectMerged(id, partner.id);
        })
    },
    { name: 'deleted by the user', change: deleteByUser },
    {
        name: 'converted to a transfer by the user',
        change: (id: number, { card }: SeededAccounts) => convertIncomeByUser(id, card.id)
    },
    {
        name: 'converted to a transfer and deleted by the user',
        change: Effect.fnUntraced(function* (id: number, { card }: SeededAccounts) {
            yield* convertIncomeByUser(id, card.id);
            yield* deleteByUser(id);
        })
    }
];

const readUpdatedBalance = Effect.fnUntraced(function* (accountId: number) {
    yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);

    return (yield* fetchAccountBalance(accountId)) ?? 0;
});

describe('consolidation/refused-transfer-income', () => {
    it.effect('merges the income into the next transfer when the closest one may not be merged, and keeps a second income', () =>
        Effect.gen(function* () {
            const { card, income, next, refused, savings } = yield* seedRefusedAndNext;
            const before = yield* testQueryService.findTransactionById(refused.id);
            const matching = yield* income('matching', 1);

            yield* consolidate();

            const mergedId = yield* parentIdOf(next.id);
            expect(isDefined(mergedId)).toBe(true);
            expect(yield* parentIdOf(matching.id)).toBe(mergedId);
            expect(yield* testQueryService.findTransactionById(refused.id)).toEqual(before);
            expect(yield* fetchAccountBalance(card.id)).toBe(-2 * AMOUNT);
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);

            const second = yield* income('second', 2);
            yield* consolidate();
            yield* consolidate();

            expect(yield* parentIdOf(second.id)).toBeNull();
            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps every income when more than one fits the next transfer', () =>
        Effect.gen(function* () {
            const { income, next, savings, transfer } = yield* seedRefusedAndNext;
            const last = yield* transfer('last', 5);
            const first = yield* income('first', 1);
            const second = yield* income('second', 10);
            yield* consolidateAndExpectUnmerged([next.id, last.id, first.id, second.id], savings.id, 5 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect(
        'keeps the income next to a manual transfer already merged with its bank expense, because separating it would undo both',
        () =>
            Effect.gen(function* () {
                const { card, income, manualTransfer, savings, transfer } = yield* seedAccounts;
                yield* stampByUser((yield* transfer('refused', 0)).id);
                const bankExpense = yield* manualTransfer(3);
                const other = yield* income('other', 1);
                yield* consolidateAndExpectUnmerged([other.id], savings.id, 3 * AMOUNT);

                expect(isDefined(yield* parentIdOf(bankExpense.id))).toBe(true);
                expect(yield* fetchAccountBalance(card.id)).toBe(-2 * AMOUNT);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not count a transfer that may not be merged in the duplicate preview', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedAccounts;
            const refused = yield* transfer('refused', 0);
            const matching = yield* income('matching', 1);
            expect(yield* countPreview).toBe(1);

            yield* stampByUser(refused.id);
            expect(yield* countPreview).toBe(0);
            yield* consolidate();

            expect(yield* parentIdOf(matching.id)).toBeNull();
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the next income past a transfer converted by a rule that the user separated', () =>
        Effect.gen(function* () {
            const { expense, income, savings } = yield* seedAccounts;
            const rule = yield* seedTitleRule('own card', {
                type: RuleActionTypeEnum.CONVERT_TO_TRANSFER,
                categoryId: null,
                accountId: savings.id
            });
            const transferByRule = Effect.fnUntraced(function* (externalId: string, minutes: number) {
                const converted = yield* expense(externalId, minutes);
                yield* seed.updateTransaction(converted.id, { title: 'To own card' });
                yield* (yield* RuleEngineService).applyRuleToMatchingTransactions(rule.id);

                return converted;
            });
            const separatedTransfer = yield* transferByRule('separated-transfer', 0);
            const separatedIncome = yield* income('separated-income', 1);
            yield* consolidate();
            yield* separateByUser(separatedIncome.id);
            const next = yield* transferByRule('next', 125);
            const matching = yield* income('matching', 30);

            yield* consolidate();

            expect([yield* parentIdOf(separatedTransfer.id), yield* parentIdOf(separatedIncome.id)]).toEqual([null, null]);
            yield* expectMerged(matching.id, next.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the income when the user deleted the income of the next transfer, and still merges that income delivered again', () =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedDeletedIncome(3);
            const other = yield* income('other', 1);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 3 * AMOUNT);

            const deliveredAgain = yield* income('own', 3);
            yield* consolidate();

            yield* expectMerged(deliveredAgain.id, next.id);
            expect(yield* parentIdOf(other.id)).toBeNull();
            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges a deleted income delivered again behind a refused transfer', () =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedDeletedIncome(1);
            const deliveredAgain = yield* income('own', 1);

            yield* consolidate();

            yield* expectMerged(deliveredAgain.id, next.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'with bank IDs', ownId: 'own', otherId: 'other' },
        { name: 'without bank IDs', ownId: null, otherId: null },
        { name: 'with empty bank IDs', ownId: '', otherId: '' }
    ])('keeps the income when the user changed the income of the next transfer, $name', ({ ownId, otherId }) =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedRefusedAndNext;
            const own = yield* income(ownId, 3);
            yield* setAmountByUser(own.id, AMOUNT / 2);
            const other = yield* income(otherId, 1);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 3.5 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(
        [
            { name: 'missing', emptyId: null, externalSource: ExternalSourceEnum.MONOBANK },
            { name: 'empty', emptyId: '', externalSource: ExternalSourceEnum.MONOBANK },
            { name: 'missing because the user typed it', emptyId: null, externalSource: null }
        ].flatMap(({ name, ...own }) => [
            { ...own, name: `converted, bank ID ${name}`, balance: 4 * AMOUNT, change: convertIncomeByUser },
            { ...own, name: `deleted, bank ID ${name}`, balance: 3 * AMOUNT, change: deleteByUser }
        ])
    )('keeps the income when the income of the next transfer was $name', ({ emptyId, externalSource, balance, change }) =>
        Effect.gen(function* () {
            const { card, income, next, savings } = yield* seedRefusedAndNext;
            const own = yield* income(emptyId, 3);
            yield* seed.updateTransaction(own.id, { externalSource });
            yield* change(own.id, card.id);
            const other = yield* income(balance === 3 * AMOUNT ? emptyId : 'other', 1);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, balance);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'external', close: markExternal },
        { name: 'archived', close: archive }
    ])('keeps an income from the IBAN of an account that is now $name', ({ close }) =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedRefusedAndNext;
            const wallet = yield* seed.account({ title: 'Wallet' });
            yield* testDb.update(AccountEntityTable).set({ iban: WALLET_IBAN }).where(eq(AccountEntityTable.id, wallet.id));
            yield* close(wallet.id);
            const other = yield* income('other', 1, WALLET_IBAN);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('brings back an income merged next to a converted income saved in the form, once the user separates it', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedAccounts;
            const wallet = yield* seed.account({ title: 'Wallet' });
            const own = yield* income('own', 0);
            yield* convertIncomeByUser(own.id, wallet.id);
            const [{ entries }] = yield* (yield* TransactionRepository).findByIds([own.id]);
            yield* (yield* TransactionService).updateById(own.id, {
                entries: entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount), externalId: null })),
                tagIds: []
            });
            const next = yield* transfer('next', 3);
            const other = yield* income('other', 1);
            yield* consolidate();
            yield* expectMerged(other.id, next.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);

            yield* separateByUser(other.id);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 3 * AMOUNT);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the income when the user separated the next transfer from an income that is now on another day', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedAccounts;
            const next = yield* transfer('next', 3);
            const own = yield* income('own', 3);
            yield* consolidate();
            yield* separateByUser(own.id);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ operatedAt: new Date(OPERATED_AT.getTime() - 24 * 60 * MINUTE) })
                .where(eq(TransactionEntityTable.id, own.id));
            yield* stampByUser((yield* transfer('refused', 0)).id);
            const other = yield* income('other', 1);
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 4 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'within two hours', minutes: 4 },
        { name: 'outside two hours', minutes: 183 }
    ])('counts every income once the own income of the next transfer arrives later, dated $name', ({ minutes }) =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedRefusedAndNext;
            const other = yield* income('other', 1);
            yield* consolidate();
            const own = yield* income('own', minutes);
            yield* consolidate();
            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);

            yield* separateByUser(other.id);
            yield* consolidate();
            expect(yield* parentIdOf(other.id)).toBeNull();
            expect(isDefined(yield* parentIdOf(own.id))).toBe(minutes === 4);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'the card has another one', iban: WALLET_IBAN },
        { name: 'the card has none', iban: null }
    ])('keeps an income that names the IBAN of somebody else when $name', ({ iban }) =>
        Effect.gen(function* () {
            const { card, income, next, savings } = yield* seedRefusedAndNext;
            yield* testDb.update(AccountEntityTable).set({ iban }).where(eq(AccountEntityTable.id, card.id));
            const other = yield* income('other', 1, 'UA213223130000026007233566001');
            yield* consolidateAndExpectUnmerged([next.id, other.id], savings.id, 3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a rent income, whose bank code is only in the same group as transfers', () =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedRefusedAndNext;
            const rent = yield* income('rent', 1);
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ mccCategoryId: (yield* testQueryService.findMccByCode('6513')).id })
                .where(eq(TransactionEntryEntityTable.transactionId, rent.id));
            yield* consolidateAndExpectUnmerged([next.id, rent.id], savings.id, 3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges a bank transfer income, not one from an account that is now external, past an edited manual transfer', () =>
        Effect.gen(function* () {
            const { income, manualTransfer, savings, transfer } = yield* seedAccounts;
            const wallet = yield* seed.account({ title: 'Wallet' });
            const bankExpense = yield* manualTransfer(0);
            yield* consolidate();
            yield* stampByUser((yield* parentIdOf(bankExpense.id)) ?? 0);
            yield* stampByUser((yield* transfer('refused', 0)).id);
            const fromWallet = yield* income('from-wallet', 1);
            yield* convertIncomeByUser(fromWallet.id, wallet.id);
            yield* markExternal(wallet.id);
            const next = yield* transfer('next', 3);
            yield* consolidate();
            expect(yield* parentIdOf(fromWallet.id)).toBeNull();
            expect(yield* fetchAccountBalance(savings.id)).toBe(4 * AMOUNT);

            yield* testDb.delete(TransactionEntityTable).where(eq(TransactionEntityTable.id, fromWallet.id));
            const matching = yield* income('matching', 1);
            yield* consolidate();
            yield* expectMerged(matching.id, next.id);
            expect(yield* readUpdatedBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(INCOME_CHANGES)('keeps an income next to a refused transfer that was $name', ({ change }) =>
        Effect.gen(function* () {
            const seeded = yield* seedAccounts;
            const changed = yield* seeded.income('changed', 1);
            yield* change(changed.id, seeded);
            const before = yield* readUpdatedBalance(seeded.savings.id);
            yield* stampByUser((yield* seeded.transfer('refused', 0)).id);
            const next = yield* seeded.transfer('next', 3);
            yield* consolidateAndExpectUnmerged([changed.id, next.id], seeded.savings.id, before + 2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([...INCOME_CHANGES, ...OWN_INCOME_CHANGES])(
        'keeps another income when the own income of the next transfer was $name',
        ({ change }) =>
            Effect.gen(function* () {
                const seeded = yield* seedAccounts;
                const own = yield* seeded.plainIncome('own', 3);
                yield* change(own.id, seeded);
                const before = yield* readUpdatedBalance(seeded.savings.id);
                yield* stampByUser((yield* seeded.transfer('refused', 0)).id);
                const next = yield* seeded.transfer('next', 3);
                const other = yield* seeded.income('other', 1);
                yield* consolidate();
                expect(yield* parentIdOf(other.id)).toBeNull();
                const nextParentId = yield* parentIdOf(next.id);
                const isOwnMerged = isDefined(nextParentId) && nextParentId === (yield* parentIdOf(own.id));
                expect(yield* fetchAccountBalance(seeded.savings.id)).toBe(before + (isOwnMerged ? 2 : 3) * AMOUNT);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'leaves the income as it is when the next transfer is from just before the start date', seconds: -1, balance: 3 * AMOUNT },
        { name: 'merges the income when only the next transfer is from after the start date', seconds: 0, balance: 2 * AMOUNT }
    ])('$name', ({ seconds, balance }) =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedAccountsAt(new Date(START.getTime() + seconds * 1000));
            yield* stampByUser((yield* transfer('refused', -230)).id);
            yield* transfer('next', 0);
            yield* income('matching', -118);
            yield* consolidate();
            expect(yield* fetchAccountBalance(savings.id)).toBe(balance);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(UNMARKED_BY_OLD_VERSIONS.flatMap(change => VERSIONS.map(version => ({ ...change, ...version }))))(
        'keeps the income when the user $name with $version',
        ({ balance, change, finish, start }) =>
            Effect.gen(function* () {
                const seeded = yield* seedAccountsAt(start);
                const other = yield* seeded.income('other', 1);
                yield* change(other.id, seeded);
                yield* stampByUser((yield* seeded.transfer('refused', 0)).id);
                yield* finish;
                yield* consolidateAndExpectUnmerged([other.id], seeded.savings.id, balance);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges an income that got its category from AI', () =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedRefusedAndNext;
            const matching = yield* income('matching', 1);
            yield* categorizeByAi(matching.id);
            yield* consolidate();
            yield* expectMerged(matching.id, next.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves the income to its own bank expense', () =>
        Effect.gen(function* () {
            const { expense, income, next, savings } = yield* seedRefusedAndNext;
            const other = yield* seed.account({ title: 'Other card' });
            const ownExpense = yield* expense('own-expense', 1, other.id);
            const matching = yield* income('matching', 1);

            yield* consolidate();

            yield* expectMerged(matching.id, ownExpense.id);
            expect(yield* parentIdOf(next.id)).toBeNull();
            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves the income to the own account whose IBAN it names', () =>
        Effect.gen(function* () {
            const { income, next, savings } = yield* seedRefusedAndNext;
            const wallet = yield* seed.account({ title: 'Wallet', iban: WALLET_IBAN, syncZone: HOUSEHOLD_SYNC_ZONE });
            const matching = yield* income('matching', 1, WALLET_IBAN);

            yield* consolidate();

            expect((yield* testQueryService.findTransactionById(matching.id)).type).toBe(TransactionTypeEnum.TRANSFER);
            expect(yield* parentIdOf(next.id)).toBeNull();
            expect(yield* fetchAccountBalance(wallet.id)).toBe(-AMOUNT);
            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('waits for the full run, because its own bank expense can still arrive', () =>
        Effect.gen(function* () {
            const { income, next, refused } = yield* seedRefusedAndNext;
            const matching = yield* income('matching', 1);

            yield* consolidate({
                transactionIds: [refused.id, next.id, matching.id],
                operatedAtFrom: OPERATED_AT,
                operatedAtTo: new Date(OPERATED_AT.getTime() + 3 * MINUTE)
            });
            expect(yield* parentIdOf(matching.id)).toBeNull();

            yield* consolidate();
            yield* expectMerged(matching.id, next.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the income when the next transfer goes to a hidden account', () =>
        Effect.gen(function* () {
            const { income, transfer } = yield* seedAccounts;
            const bankSavings = yield* seed.bankSyncAccount('Bank savings', ExternalSourceEnum.MONOBANK, null);
            const hidden = yield* seed.account({ title: 'Hidden' });
            const refused = yield* transfer('refused', 0, bankSavings.id);
            const next = yield* transfer('next', 3, hidden.id);
            yield* stampByUser(refused.id);
            yield* testDb.update(AccountEntityTable).set({ isActive: false }).where(eq(AccountEntityTable.id, hidden.id));
            const matching = yield* income('matching', 1, null, bankSavings.id);

            yield* consolidate();

            expect([yield* parentIdOf(next.id), yield* parentIdOf(matching.id)]).toEqual([null, null]);
            expect(yield* fetchAccountBalance(hidden.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );
});
