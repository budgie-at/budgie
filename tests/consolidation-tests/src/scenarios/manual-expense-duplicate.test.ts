import {
    AccountTypeEnum,
    CategorySourceEnum,
    Db,
    DebtEventRepository,
    ExternalSourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTypeEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { expectConsolidationParent, fetchLedgerBalances, fetchOwnLedgerEntries } from '../harness/consolidation-revert-audit';
import {
    MANUAL_EXPENSE_DUPLICATE_TIME_WINDOW_SECONDS,
    buildManualExpenseDuplicateAmount,
    seedManualExpenseDuplicateAccounts,
    seedManualExpenseDuplicatePair,
    seedManualExpenseDuplicatePairs
} from '../harness/manual-expense-duplicate-fixture';
import { expectSecondConsolidationRunStable, runConsolidation } from '../harness/run-consolidation';
import { testQueryService, testSeedService, TestLayer, unconsolidateById } from '../harness/test-context';

import type { ManualExpenseDuplicateAccountsInterface } from '../harness/interface/manual-expense-duplicate-accounts.interface';

const SUPPORTING_PAIR_INDEXES = [0, 1, 2] as const;
const APPROXIMATE_TIME_WINDOW_SECONDS = 3 * 60 * 60;
const ONE_PERCENT_DIVISOR = 100;

const buildOnePercentDelta = (index: number): number => buildManualExpenseDuplicateAmount(index) / ONE_PERCENT_DIVISOR;

const expectManualExpenseDuplicateConsolidated = (syncedTransactionId: number, manualTransactionId: number) =>
    Effect.gen(function* () {
        expect((yield* testQueryService.fetchTransactionById(syncedTransactionId)).consolidationType).toBe(
            TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE
        );
        yield* expectConsolidationParent(manualTransactionId, syncedTransactionId);
    });

const expectAllPairsConsolidated = (pairs: ReadonlyArray<Effect.Success<ReturnType<typeof seedManualExpenseDuplicatePair>>>) =>
    Effect.gen(function* () {
        expect(yield* runConsolidation()).toEqual({ found: pairs.length, consolidated: pairs.length });
        yield* Effect.forEach(pairs, ({ synced, manual }) => expectManualExpenseDuplicateConsolidated(synced.id, manual.id));
    });

const seedDebtAccountAndPair = Effect.fnUntraced(function* () {
    const accounts = yield* seedManualExpenseDuplicateAccounts();
    const debtAccount = yield* testSeedService.account({ title: 'Debt', type: AccountTypeEnum.DEBT });
    yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
    const { synced, manual } = yield* seedManualExpenseDuplicatePair({ accounts, index: 3 });

    return { accounts, debtAccount, synced, manual };
});

const expectUntouched = (transactionIds: readonly number[]) =>
    Effect.forEach(transactionIds, transactionId =>
        Effect.gen(function* () {
            const transaction = yield* testQueryService.fetchTransactionById(transactionId);

            expect(transaction.consolidationType).toBeNull();
            expect(transaction.consolidationParentTransactionId).toBeNull();
        })
    );

const expectPairsSkipped = (accounts: ManualExpenseDuplicateAccountsInterface, indexes: readonly number[]) =>
    Effect.gen(function* () {
        const pairs = yield* seedManualExpenseDuplicatePairs(accounts, indexes);

        expect(yield* runConsolidation()).toEqual({ found: 0, consolidated: 0 });
        yield* expectUntouched(pairs.flatMap(({ synced, manual }) => [synced.id, manual.id]));
    });

const fetchSyncedEntry = (transactionId: number) =>
    Effect.gen(function* () {
        const [entry] = yield* fetchOwnLedgerEntries(transactionId);

        if (!isDefined(entry)) {
            throw new Error(`Ledger entry for transaction ${transactionId} not found`);
        }

        return entry;
    });

layer(TestLayer)('consolidation/manual-expense-duplicate', it => {
    it.effect('hides manual expenses under their synced duplicates and carries the manual category, tags and comment', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const category = yield* testSeedService.category('Groceries');
            const tag = yield* testSeedService.tag('Family');
            const pairs = yield* Effect.forEach(SUPPORTING_PAIR_INDEXES, index =>
                seedManualExpenseDuplicatePair({ accounts, index, manualCategoryId: category.id, manualComment: `Manual note ${index}` })
            );
            yield* Effect.forEach(pairs, ({ manual }) => testSeedService.transactionTag(manual.id, tag.id));
            const balancesBefore = yield* fetchLedgerBalances([accounts.syncedAccount.id, accounts.manualAccount.id]);

            expect(yield* runConsolidation()).toEqual({ found: 3, consolidated: 3 });

            for (const [index, { synced, manual }] of pairs.entries()) {
                yield* expectManualExpenseDuplicateConsolidated(synced.id, manual.id);

                const syncedEntry = yield* fetchSyncedEntry(synced.id);

                expect(syncedEntry.categoryId).toBe(category.id);
                expect(syncedEntry.categorySource).toBe(CategorySourceEnum.MANUAL_EXPENSE_DUPLICATE);
                expect(yield* testQueryService.fetchTransactionTagIds(synced.id)).toEqual([tag.id]);
                expect((yield* testQueryService.fetchTransactionById(synced.id)).comment).toBe(`Manual note ${index}`);
            }

            expect(yield* fetchLedgerBalances([accounts.syncedAccount.id, accounts.manualAccount.id])).toEqual([
                balancesBefore[0],
                [accounts.manualAccount.id, 0]
            ]);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect('keeps the category of an already categorized synced expense and copies nothing onto it', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const manualCategory = yield* testSeedService.category('Groceries');
            const syncedCategory = yield* testSeedService.category('Restaurants');
            const tag = yield* testSeedService.tag('Family');
            const pairs = yield* Effect.forEach(SUPPORTING_PAIR_INDEXES, index =>
                seedManualExpenseDuplicatePair({ accounts, index, manualCategoryId: manualCategory.id, manualComment: 'Manual note' })
            );
            const [{ synced, manual }] = pairs;
            const syncedEntry = yield* fetchSyncedEntry(synced.id);

            yield* testSeedService.transactionTag(manual.id, tag.id);
            yield* testSeedService.entryCategory(syncedEntry.id, syncedCategory.id, CategorySourceEnum.AI);

            expect((yield* runConsolidation()).consolidated).toBe(3);

            yield* expectManualExpenseDuplicateConsolidated(synced.id, manual.id);
            expect(yield* fetchSyncedEntry(synced.id)).toMatchObject({
                categoryId: syncedCategory.id,
                categorySource: CategorySourceEnum.AI
            });
            expect(yield* testQueryService.fetchTransactionTagIds(synced.id)).toEqual([]);
            expect((yield* testQueryService.fetchTransactionById(synced.id)).comment).toBe('');
        })
    );

    it.effect('skips a synced expense matching two manual expenses and a manual expense matching two synced expenses', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const syncedAmbiguous = yield* seedManualExpenseDuplicatePair({ accounts, index: 3 });
            const secondManual = yield* testSeedService.manualExpense({
                accountId: accounts.manualAccount.id,
                amount: buildManualExpenseDuplicateAmount(3),
                operatedAt: new Date(
                    (yield* testQueryService.fetchTransactionById(syncedAmbiguous.manual.id)).operatedAt.getTime() + 60_000
                )
            });
            const manualAmbiguous = yield* seedManualExpenseDuplicatePair({ accounts, index: 4 });
            const secondSynced = yield* testSeedService.bankPairExpense(
                { externalId: 'manual-duplicate-second-synced', operatedAt: manualAmbiguous.manual.operatedAt },
                { accountId: accounts.syncedAccount.id, amount: buildManualExpenseDuplicateAmount(4) }
            );

            expect(yield* runConsolidation()).toEqual({ found: 3, consolidated: 3 });

            yield* expectUntouched([
                syncedAmbiguous.synced.id,
                syncedAmbiguous.manual.id,
                secondManual.id,
                manualAmbiguous.synced.id,
                manualAmbiguous.manual.id,
                secondSynced.id
            ]);
        })
    );

    it.effect('requires at least three unambiguous pairs between the manual account and the synced bank', () =>
        Effect.gen(function* () {
            yield* expectPairsSkipped(yield* seedManualExpenseDuplicateAccounts(), [0, 1]);
        })
    );

    it.effect('counts support per synced bank so a pair from another bank does not borrow it', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const otherBankPair = yield* seedManualExpenseDuplicatePair({ accounts, index: 3 });

            yield* testSeedService.updateTransaction(otherBankPair.synced.id, { externalSource: ExternalSourceEnum.PRIVATBANK });

            expect((yield* runConsolidation()).consolidated).toBe(3);
            yield* expectUntouched([otherBankPair.synced.id, otherBankPair.manual.id]);
        })
    );

    it.effect('counts support per synced account so pairs spread over several cards do not add up', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const pairs = yield* Effect.forEach(SUPPORTING_PAIR_INDEXES, index =>
                Effect.gen(function* () {
                    const syncedAccount = yield* testSeedService.account({
                        title: `Privat card ${index}`,
                        type: AccountTypeEnum.BANK_SYNC,
                        externalId: `privat-card-${index}`
                    });

                    return yield* seedManualExpenseDuplicatePair({ accounts: { ...accounts, syncedAccount }, index });
                })
            );
            const balancesBefore = yield* fetchLedgerBalances([accounts.manualAccount.id]);

            expect(yield* runConsolidation()).toEqual({ found: 0, consolidated: 0 });
            yield* expectUntouched(pairs.flatMap(({ synced, manual }) => [synced.id, manual.id]));
            expect(yield* fetchLedgerBalances([accounts.manualAccount.id])).toEqual(balancesBefore);
        })
    );

    it.effect('ignores manual expenses on cash accounts', () =>
        Effect.gen(function* () {
            yield* expectPairsSkipped(yield* seedManualExpenseDuplicateAccounts(AccountTypeEnum.CASH), SUPPORTING_PAIR_INDEXES);
        })
    );

    it.effect('ignores imported expenses on a manual BANK account', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const pairs = yield* Effect.forEach(SUPPORTING_PAIR_INDEXES, index =>
                seedManualExpenseDuplicatePair({ accounts, index, manualExternalSource: ExternalSourceEnum.MONOBANK })
            );

            expect(yield* runConsolidation()).toEqual({ found: 0, consolidated: 0 });
            yield* expectUntouched(pairs.flatMap(({ synced, manual }) => [synced.id, manual.id]));
        })
    );

    it.effect('ignores manual expenses in a different instrument', () =>
        Effect.gen(function* () {
            const usd = yield* testSeedService.instrument({ code: 'USD', name: 'US Dollar', symbol: '$' });
            yield* expectPairsSkipped(yield* seedManualExpenseDuplicateAccounts(AccountTypeEnum.BANK, usd.id), SUPPORTING_PAIR_INDEXES);
        })
    );

    it.effect('requires exactly equal amounts when the expenses are more than three hours apart', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const offByOne = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 3,
                manualAmountDelta: 1,
                manualOperatedAtOffsetSeconds: APPROXIMATE_TIME_WINDOW_SECONDS + 1
            });

            expect((yield* runConsolidation()).consolidated).toBe(3);
            yield* expectUntouched([offByOne.synced.id, offByOne.manual.id]);
        })
    );

    it.effect('matches a hand-typed amount up to one percent off when the expenses are at most three hours apart', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const roundedUp = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 3,
                manualAmountDelta: buildOnePercentDelta(3),
                manualOperatedAtOffsetSeconds: -APPROXIMATE_TIME_WINDOW_SECONDS
            });
            const roundedDown = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 4,
                manualAmountDelta: -buildOnePercentDelta(4),
                manualOperatedAtOffsetSeconds: APPROXIMATE_TIME_WINDOW_SECONDS
            });

            expect((yield* runConsolidation()).consolidated).toBe(5);
            yield* expectManualExpenseDuplicateConsolidated(roundedUp.synced.id, roundedUp.manual.id);
            yield* expectManualExpenseDuplicateConsolidated(roundedDown.synced.id, roundedDown.manual.id);
            expect((yield* fetchSyncedEntry(roundedUp.synced.id)).amount).toBe(buildManualExpenseDuplicateAmount(3));
        })
    );

    it.effect('skips a hand-typed amount more than one percent off or more than three hours apart', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const tooFarOff = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 3,
                manualAmountDelta: buildOnePercentDelta(3) + 1
            });
            const tooLate = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 4,
                manualAmountDelta: buildOnePercentDelta(4),
                manualOperatedAtOffsetSeconds: APPROXIMATE_TIME_WINDOW_SECONDS + 1
            });

            expect((yield* runConsolidation()).consolidated).toBe(3);
            yield* expectUntouched([tooFarOff.synced.id, tooFarOff.manual.id, tooLate.synced.id, tooLate.manual.id]);
        })
    );

    it.effect('skips an approximate match when a second hand-typed expense also fits the synced one', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const approximate = yield* seedManualExpenseDuplicatePair({ accounts, index: 3, manualAmountDelta: buildOnePercentDelta(3) });
            const competingManual = yield* testSeedService.manualExpense({
                accountId: accounts.manualAccount.id,
                amount: buildManualExpenseDuplicateAmount(3) - buildOnePercentDelta(3),
                operatedAt: new Date(approximate.synced.operatedAt.getTime() + 60_000)
            });

            expect((yield* runConsolidation()).consolidated).toBe(3);
            yield* expectUntouched([approximate.synced.id, approximate.manual.id, competingManual.id]);
        })
    );

    it.effect('prefers the exact manual match over a second hand-typed expense within one percent', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const exact = yield* seedManualExpenseDuplicatePair({ accounts, index: 3 });
            const approximateManual = yield* testSeedService.manualExpense({
                accountId: accounts.manualAccount.id,
                amount: buildManualExpenseDuplicateAmount(3) - buildOnePercentDelta(3),
                operatedAt: new Date(exact.synced.operatedAt.getTime() + 60_000)
            });

            expect((yield* runConsolidation()).consolidated).toBe(4);
            yield* expectManualExpenseDuplicateConsolidated(exact.synced.id, exact.manual.id);
            yield* expectUntouched([approximateManual.id]);
        })
    );

    it.effect('matches manual expenses exactly two days apart and skips them one second later', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const atBoundary = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 3,
                manualOperatedAtOffsetSeconds: -MANUAL_EXPENSE_DUPLICATE_TIME_WINDOW_SECONDS
            });
            const beyondBoundary = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 4,
                manualOperatedAtOffsetSeconds: MANUAL_EXPENSE_DUPLICATE_TIME_WINDOW_SECONDS + 1
            });

            expect((yield* runConsolidation()).consolidated).toBe(4);
            yield* expectManualExpenseDuplicateConsolidated(atBoundary.synced.id, atBoundary.manual.id);
            yield* expectUntouched([beyondBoundary.synced.id, beyondBoundary.manual.id]);
        })
    );

    it.effect('leaves a synced expense linked to a debt to the user', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const debtAccount = yield* testSeedService.account({ title: 'Debt', type: AccountTypeEnum.DEBT });
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const syncedDebtPair = yield* seedManualExpenseDuplicatePair({ accounts, index: 3 });

            yield* testSeedService.debtEvent(syncedDebtPair.synced.id, debtAccount.id, buildManualExpenseDuplicateAmount(3));

            expect((yield* runConsolidation()).consolidated).toBe(3);
            yield* expectUntouched([syncedDebtPair.synced.id, syncedDebtPair.manual.id]);
        })
    );

    it.effect.each([true, false])(
        'merges a debt-linked manual expense and moves its debt event to the synced expense and back on undo (entry linked: %s)',
        isEntryLinked =>
            Effect.gen(function* () {
                const debtEventRepository = yield* DebtEventRepository;
                const { accounts, debtAccount, synced, manual } = yield* seedDebtAccountAndPair();
                const [manualEntry] = yield* testQueryService.fetchEntriesByTransactionId(manual.id);
                const debtEvent = yield* testSeedService.debtEvent(
                    manual.id,
                    debtAccount.id,
                    buildManualExpenseDuplicateAmount(3),
                    isEntryLinked ? manualEntry.id : null
                );
                const balancesBefore = yield* fetchLedgerBalances([accounts.syncedAccount.id, debtAccount.id]);

                expect((yield* runConsolidation()).consolidated).toBe(4);
                yield* expectManualExpenseDuplicateConsolidated(synced.id, manual.id);
                expect((yield* debtEventRepository.findByTransactionId(synced.id))?.id).toBe(debtEvent.id);
                expect(yield* debtEventRepository.findByTransactionId(manual.id)).toBeUndefined();
                expect(yield* fetchLedgerBalances([accounts.syncedAccount.id, debtAccount.id])).toEqual(balancesBefore);

                yield* unconsolidateById(synced.id);

                yield* expectUntouched([synced.id, manual.id]);
                expect((yield* debtEventRepository.findByTransactionId(manual.id))?.id).toBe(debtEvent.id);
                expect(yield* debtEventRepository.findByTransactionId(synced.id)).toBeUndefined();
            })
    );

    it.effect.each([false, true])(
        '#2480 deletes a merged manual expense together with its debt (merge has another source: %s)',
        hasOtherSource =>
            Effect.gen(function* () {
                const { accounts, debtAccount, synced, manual } = yield* seedDebtAccountAndPair();
                const [manualEntry] = yield* testQueryService.fetchEntriesByTransactionId(manual.id);

                yield* testSeedService.debtEvent(manual.id, debtAccount.id, buildManualExpenseDuplicateAmount(3), manualEntry.id);
                expect((yield* runConsolidation()).consolidated).toBe(4);
                if (hasOtherSource) {
                    const other = yield* seedManualExpenseDuplicatePair({ accounts, index: 4 });

                    yield* Db.query(db =>
                        db
                            .update(TransactionEntityTable)
                            .set({ consolidationParentTransactionId: synced.id })
                            .where(eq(TransactionEntityTable.id, other.manual.id))
                    );
                    yield* Db.query(db =>
                        db
                            .update(TransactionEntryEntityTable)
                            .set({ transactionId: synced.id, originalTransactionId: other.manual.id })
                            .where(eq(TransactionEntryEntityTable.transactionId, other.manual.id))
                    );
                }

                yield* Effect.flatMap(TransactionService, service => service.deleteById(manual.id));

                expect((yield* testQueryService.fetchTransactionById(synced.id)).consolidationType).toBe(
                    hasOtherSource ? TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE : null
                );
                expect(yield* fetchLedgerBalances([debtAccount.id])).toEqual([[debtAccount.id, 0]]);
                expect(yield* Effect.flatMap(DebtEventRepository, repository => repository.findByTransactionId(synced.id))).toBeUndefined();
            })
    );

    it.effect('keeps a debt event attached after the merge on the synced expense when the merge is undone', () =>
        Effect.gen(function* () {
            const debtEventRepository = yield* DebtEventRepository;
            const { debtAccount, synced, manual } = yield* seedDebtAccountAndPair();

            expect((yield* runConsolidation()).consolidated).toBe(4);

            const syncedEntry = (yield* testQueryService.fetchEntriesByTransactionId(synced.id)).find(
                entry => !isDefined(entry.originalTransactionId)
            );
            const debtEvent = yield* testSeedService.debtEvent(
                synced.id,
                debtAccount.id,
                buildManualExpenseDuplicateAmount(3),
                syncedEntry?.id
            );

            yield* unconsolidateById(synced.id);

            yield* expectUntouched([synced.id, manual.id]);
            expect((yield* debtEventRepository.findByTransactionId(synced.id))?.id).toBe(debtEvent.id);
            expect(yield* debtEventRepository.findByTransactionId(manual.id)).toBeUndefined();
        })
    );

    it.effect('merges manual incomes into their synced duplicates and skips an income outside the window', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const pairs = yield* Effect.forEach(SUPPORTING_PAIR_INDEXES, index =>
                seedManualExpenseDuplicatePair({ accounts, index, type: TransactionTypeEnum.INCOME })
            );
            const beyondBoundary = yield* seedManualExpenseDuplicatePair({
                accounts,
                index: 3,
                type: TransactionTypeEnum.INCOME,
                manualOperatedAtOffsetSeconds: MANUAL_EXPENSE_DUPLICATE_TIME_WINDOW_SECONDS + 1
            });
            const balancesBefore = yield* fetchLedgerBalances([accounts.syncedAccount.id]);

            yield* expectAllPairsConsolidated(pairs);

            yield* expectUntouched([beyondBoundary.synced.id, beyondBoundary.manual.id]);
            expect(yield* fetchLedgerBalances([accounts.syncedAccount.id])).toEqual(balancesBefore);
            expect(yield* fetchLedgerBalances([accounts.manualAccount.id])).toEqual([
                [accounts.manualAccount.id, buildManualExpenseDuplicateAmount(3)]
            ]);
        })
    );

    it.effect('never pairs a manual income with a synced expense of the same amount', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const synced = yield* testSeedService.bankPairExpense(
                { externalId: 'manual-duplicate-opposite-type', operatedAt: new Date('2026-01-10T10:00:00Z') },
                { accountId: accounts.syncedAccount.id, amount: buildManualExpenseDuplicateAmount(5) }
            );
            const manual = yield* testSeedService.manualExpense({
                accountId: accounts.manualAccount.id,
                amount: buildManualExpenseDuplicateAmount(5),
                operatedAt: new Date('2026-01-10T10:00:00Z'),
                type: TransactionTypeEnum.INCOME
            });

            expect((yield* runConsolidation()).consolidated).toBe(3);
            yield* expectUntouched([synced.id, manual.id]);
        })
    );

    it.effect('merges CSV-imported expenses on a legacy manual BANK account', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const pairs = yield* Effect.forEach(SUPPORTING_PAIR_INDEXES, index =>
                seedManualExpenseDuplicatePair({ accounts, index, manualExternalSource: ExternalSourceEnum.CSV })
            );

            yield* expectAllPairsConsolidated(pairs);
        })
    );

    it.effect('limits a scoped run to scoped pairs while counting account support over the full history', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();
            const pairs = yield* seedManualExpenseDuplicatePairs(accounts, SUPPORTING_PAIR_INDEXES);
            const [scopedPair, ...unscopedPairs] = pairs;

            const result = yield* runConsolidation({
                operatedAtFrom: new Date(scopedPair.synced.operatedAt.getTime() - 60_000),
                operatedAtTo: new Date(scopedPair.synced.operatedAt.getTime() + 60_000),
                transactionIds: [scopedPair.synced.id]
            });

            expect(result).toEqual({ found: 1, consolidated: 1 });
            yield* expectManualExpenseDuplicateConsolidated(scopedPair.synced.id, scopedPair.manual.id);
            yield* expectUntouched(unscopedPairs.flatMap(({ synced, manual }) => [synced.id, manual.id]));
        })
    );
});
