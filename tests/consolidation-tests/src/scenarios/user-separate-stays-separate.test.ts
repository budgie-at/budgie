import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import { RefundConsolidationService } from '@budgie/consolidation';
import {
    AccountEntityTable,
    AccountTypeEnum,
    HOUSEHOLD_SYNC_ZONE,
    PRECISION,
    RejectedGroupMemberSyncIdsSchema,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionRejectedGroupEntityTable
} from '@budgie/contracts';
import {
    AccountBalanceIncrementalService,
    TransactionService,
    TransactionTransferService,
    TransferConsolidationService
} from '@budgie/ledger';
import { expect, layer, vi } from '@effect/vitest';
import { eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { fetchLedgerBalances, fetchSingleCanonicalId } from '../harness/consolidation-revert-audit';
import {
    seedManualExpenseDuplicateAccounts,
    seedManualExpenseDuplicatePair,
    seedManualExpenseDuplicatePairs
} from '../harness/manual-expense-duplicate-fixture';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const TRANSFER_PAIR_AMOUNT = 250 * PRECISION;
const SECOND_INCOME_OFFSET_MS = 10_000;
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const ATM_TITLE = 'ATM PRIVAT KYIV';

const seedAtmWithdrawal = Effect.gen(function* () {
    const atmMcc = yield* testQueryService.findMccByCode('6011');
    const card = yield* testSeedService.account({ title: 'Card', type: AccountTypeEnum.BANK_SYNC });

    yield* testSeedService.account({
        title: 'Cash',
        type: AccountTypeEnum.CASH,
        instrumentId: card.instrumentId,
        createdAt: new Date(Date.now() - 30 * DAY_MILLISECONDS)
    });

    const withdrawal = yield* testSeedService.bankPairExpense(
        { externalId: 'atm-withdrawal', operatedAt: new Date(Date.now() - DAY_MILLISECONDS) },
        { accountId: card.id, amount: 500 * PRECISION, mccCategoryId: atmMcc.id }
    );

    return { withdrawal, card, atmMccId: atmMcc.id };
});

const separateAtmWithdrawalWithReversal = Effect.gen(function* () {
    const transactionService = yield* TransactionService;
    const { withdrawal, card, atmMccId } = yield* seedAtmWithdrawal;

    expect((yield* runConsolidation()).consolidated).toBe(1);
    yield* transactionService.revertConsolidationByUser(
        yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.ATM_CASH_WITHDRAWAL)
    );

    const reversal = yield* testSeedService.bankPairIncome(
        { externalId: 'atm-reversal', operatedAt: new Date(withdrawal.operatedAt.getTime() + 60_000) },
        { accountId: card.id, amount: 500 * PRECISION, mccCategoryId: atmMccId }
    );

    yield* rebuildStoredBalances;

    return { withdrawal, reversal };
});

const expectRefundKept = Effect.fnUntraced(function* (expenseId: number, refundId: number) {
    expect((yield* testQueryService.fetchTransactionById(expenseId)).consolidationType).toBe(TransactionConsolidationTypeEnum.REFUND);
    expect((yield* testQueryService.fetchTransactionById(refundId)).consolidationParentTransactionId).toBe(expenseId);
});

const mergeTransferPair = Effect.gen(function* () {
    const transferMcc = yield* testQueryService.findMccByCode('4829');
    const pair = yield* testSeedService.amountTransferPair(TRANSFER_PAIR_AMOUNT, transferMcc.id);

    expect((yield* runConsolidation()).consolidated).toBe(1);

    return {
        ...pair,
        transferMccId: transferMcc.id,
        canonicalId: yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR)
    };
});

const consolidateAndSeparate = Effect.gen(function* () {
    const transactionService = yield* TransactionService;
    const pair = yield* mergeTransferPair;

    yield* transactionService.revertConsolidationByUser(pair.canonicalId);

    return pair;
});

const expectTransferPairStaysSeparate = Effect.fnUntraced(function* (expenseId: number, incomeId: number) {
    expect(yield* runConsolidation()).toMatchObject({ found: 0, consolidated: 0 });
    expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toHaveLength(0);
    expect((yield* testQueryService.fetchTransactionById(expenseId)).consolidationParentTransactionId).toBeNull();
    expect((yield* testQueryService.fetchTransactionById(incomeId)).consolidationParentTransactionId).toBeNull();
});

layer(TestLayer)('consolidation/user-separate-stays-separate', it => {
    it.effect('does not pair a user-separated transfer pair again', () =>
        Effect.gen(function* () {
            const { expense, income } = yield* consolidateAndSeparate;

            yield* expectTransferPairStaysSeparate(expense.id, income.id);
        })
    );

    it.effect('still pairs a separated transaction with a different matching counterpart', () =>
        Effect.gen(function* () {
            const { expense, income, toAccount, transferMccId } = yield* consolidateAndSeparate;
            const otherIncome = yield* testSeedService.bankPairIncome(
                { externalId: 'tx-income-other', operatedAt: new Date(income.operatedAt.getTime() + SECOND_INCOME_OFFSET_MS) },
                { accountId: toAccount.id, amount: TRANSFER_PAIR_AMOUNT, mccCategoryId: transferMccId }
            );

            yield* rebuildStoredBalances;

            expect((yield* runConsolidation()).consolidated).toBe(1);

            const canonicalId = yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            expect((yield* testQueryService.fetchTransactionById(expense.id)).consolidationParentTransactionId).toBe(canonicalId);
            expect((yield* testQueryService.fetchTransactionById(otherIncome.id)).consolidationParentTransactionId).toBe(canonicalId);
            expect((yield* testQueryService.fetchTransactionById(income.id)).consolidationParentTransactionId).toBeNull();
        })
    );

    it.effect('records a Separate when the user deletes a merged transfer', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const { expense, income, canonicalId } = yield* mergeTransferPair;

            yield* transactionService.deleteById(canonicalId);

            yield* expectTransferPairStaysSeparate(expense.id, income.id);
        })
    );

    it.effect('remembers a Separate whose member has no sync id yet', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const { expense, income, canonicalId } = yield* mergeTransferPair;

            yield* testDb.update(TransactionEntityTable).set({ syncId: null }).where(eq(TransactionEntityTable.id, income.id));
            yield* transactionService.revertConsolidationByUser(canonicalId);

            expect((yield* testQueryService.fetchTransactionById(income.id)).syncId).not.toBeNull();
            expect(yield* testDb.select().from(TransactionRejectedGroupEntityTable)).toHaveLength(2);
            yield* expectTransferPairStaysSeparate(expense.id, income.id);
        })
    );

    it.effect('never merges a separated ATM withdrawal again', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const transferConsolidationService = yield* TransferConsolidationService;
            const { withdrawal } = yield* seedAtmWithdrawal;

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* transactionService.revertConsolidationByUser(
                yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.ATM_CASH_WITHDRAWAL)
            );

            expect(yield* runConsolidation()).toMatchObject({ found: 0, consolidated: 0 });
            expect(yield* transferConsolidationService.moveAtmCashWithdrawalsToCash([withdrawal.id])).toBe(0);
            expect((yield* testQueryService.fetchTransactionById(withdrawal.id)).consolidationParentTransactionId).toBeNull();
        })
    );

    it.effect('stores the separated group in the zone of each member transaction', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const transferMcc = yield* testQueryService.findMccByCode('4829');
            const { expense, income, fromAccount, toAccount } = yield* testSeedService.amountTransferPair(
                TRANSFER_PAIR_AMOUNT,
                transferMcc.id
            );

            yield* testDb
                .update(AccountEntityTable)
                .set({ syncZone: HOUSEHOLD_SYNC_ZONE })
                .where(inArray(AccountEntityTable.id, [fromAccount.id, toAccount.id]));
            yield* testDb
                .update(TransactionEntityTable)
                .set({ syncZone: HOUSEHOLD_SYNC_ZONE })
                .where(inArray(TransactionEntityTable.id, [expense.id, income.id]));

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* transactionService.revertConsolidationByUser(
                yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR)
            );

            const groups = yield* testDb.select().from(TransactionRejectedGroupEntityTable);

            expect(groups.map(group => [group.transactionId, group.syncZone])).toEqual(
                expect.arrayContaining([
                    [expense.id, HOUSEHOLD_SYNC_ZONE],
                    [income.id, HOUSEHOLD_SYNC_ZONE]
                ])
            );
            expect(groups).toHaveLength(2);
            expect(
                yield* Effect.forEach(groups, group => Schema.decodeEffect(RejectedGroupMemberSyncIdsSchema)(group.memberSyncIds))
            ).toEqual([expect.arrayContaining([expense.syncId, income.syncId]), expect.arrayContaining([expense.syncId, income.syncId])]);
        })
    );

    it.effect('keeps a user refund made after a Separate when automation separates rejected groups', () =>
        Effect.gen(function* () {
            const transferConsolidationService = yield* TransferConsolidationService;
            const refundConsolidationService = yield* RefundConsolidationService;
            const { expense, income } = yield* consolidateAndSeparate;

            yield* refundConsolidationService.convertToRefund({ refundIncomeTransactionId: income.id, expenseTransactionId: expense.id });
            yield* transferConsolidationService.separateRejectedGroups();

            yield* expectRefundKept(expense.id, income.id);
        })
    );

    it.effect('keeps a user refund of a separated ATM withdrawal when automation separates rejected groups', () =>
        Effect.gen(function* () {
            const transferConsolidationService = yield* TransferConsolidationService;
            const refundConsolidationService = yield* RefundConsolidationService;
            const { withdrawal, reversal } = yield* separateAtmWithdrawalWithReversal;

            yield* refundConsolidationService.convertToRefund({
                refundIncomeTransactionId: reversal.id,
                expenseTransactionId: withdrawal.id
            });
            yield* transferConsolidationService.separateRejectedGroups();

            yield* expectRefundKept(withdrawal.id, reversal.id);
        })
    );

    it.effect('pairs the reversal of a separated ATM withdrawal as a refund once and keeps it across automation rounds', () =>
        Effect.gen(function* () {
            const transferConsolidationService = yield* TransferConsolidationService;
            const { withdrawal, reversal } = yield* separateAtmWithdrawalWithReversal;

            yield* testSeedService.updateTransaction(withdrawal.id, { title: ATM_TITLE });
            yield* testSeedService.updateTransaction(reversal.id, { title: ATM_TITLE });

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* transferConsolidationService.separateRejectedGroups();
            yield* expectRefundKept(withdrawal.id, reversal.id);

            for (const _round of [1, 2, 3]) {
                expect((yield* runConsolidation()).consolidated).toBe(0);
                yield* transferConsolidationService.separateRejectedGroups();
                yield* expectRefundKept(withdrawal.id, reversal.id);
            }
        })
    );

    it.effect('keeps stored balances right when automation separation fails and retries', () =>
        Effect.gen(function* () {
            const transferConsolidationService = yield* TransferConsolidationService;
            const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
            const { withdrawal } = yield* seedAtmWithdrawal;

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* testSeedService.rejectedGroup([withdrawal.id]);
            vi.spyOn(accountBalanceIncrementalService, 'updateBalancesByAccountIds').mockImplementationOnce(() =>
                Effect.die('write failed')
            );

            expect((yield* Effect.exit(transferConsolidationService.separateRejectedGroups()))._tag).toBe('Failure');
            yield* transferConsolidationService.separateRejectedGroups();

            expect((yield* testQueryService.fetchTransactionById(withdrawal.id)).consolidationParentTransactionId).toBeNull();
            yield* assertStoredBalancesMatchLedger(testDb);
        })
    );

    it.effect('merges a separated ATM withdrawal into its manual duplicate and keeps that merge across automation', () =>
        Effect.gen(function* () {
            const transferConsolidationService = yield* TransferConsolidationService;
            const atmMcc = yield* testQueryService.findMccByCode('6011');
            const accounts = yield* seedManualExpenseDuplicateAccounts();

            yield* seedManualExpenseDuplicatePairs(accounts, [0, 1, 2]);

            const { synced, manual } = yield* seedManualExpenseDuplicatePair({ accounts, index: 3 });

            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ mccCategoryId: atmMcc.id })
                .where(eq(TransactionEntryEntityTable.transactionId, synced.id));
            yield* testSeedService.rejectedGroup([synced.id]);
            yield* rebuildStoredBalances;

            yield* runConsolidation();
            yield* transferConsolidationService.separateRejectedGroups();

            expect((yield* testQueryService.fetchTransactionById(synced.id)).consolidationType).toBe(
                TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE
            );
            expect((yield* testQueryService.fetchTransactionById(manual.id)).consolidationParentTransactionId).toBe(synced.id);
        })
    );

    it.effect('lets a separated transfer merge again once the user converts its expense into that transfer', () =>
        Effect.gen(function* () {
            const { expense, fromAccount, toAccount } = yield* consolidateAndSeparate;

            yield* Effect.flatMap(TransactionTransferService, transactionTransferService =>
                transactionTransferService.convertExpenseToTransfer({
                    id: expense.id,
                    accountId: toAccount.id,
                    customExchangeRate: 0,
                    feeEntries: []
                })
            ).pipe(Effect.provide(TransactionTransferService.layer));
            yield* rebuildStoredBalances;
            yield* runConsolidation();

            expect(yield* fetchLedgerBalances([fromAccount.id, toAccount.id])).toEqual([
                [fromAccount.id, -TRANSFER_PAIR_AMOUNT],
                [toAccount.id, TRANSFER_PAIR_AMOUNT]
            ]);
        })
    );

    it.effect('keeps a transfer separate when the user separates it again after converting its expense', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const { expense, income, toAccount } = yield* consolidateAndSeparate;

            yield* Effect.flatMap(TransactionTransferService, transactionTransferService =>
                transactionTransferService.convertExpenseToTransfer({
                    id: expense.id,
                    accountId: toAccount.id,
                    customExchangeRate: 0,
                    feeEntries: []
                })
            ).pipe(Effect.provide(TransactionTransferService.layer));
            yield* rebuildStoredBalances;

            expect((yield* runConsolidation()).consolidated).toBe(1);

            yield* transactionService.revertConsolidationByUser(
                yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR)
            );

            yield* expectTransferPairStaysSeparate(expense.id, income.id);
        })
    );
});
