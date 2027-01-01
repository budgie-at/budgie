import { ConsolidationCandidateRepository, ConsolidationRepairExecutorService } from '@budgie/consolidation';
import { TransactionEntryEntityTable, TransactionTypeEnum } from '@budgie/contracts';
import { TransactionTransferService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { seedNestedChainReclaimFixture } from '../harness/chain-reclaim-fixture';
import { fetchLedgerBalances } from '../harness/consolidation-revert-audit';
import { AMOUNT, OPERATED_AT, seedOwnTransferAccounts } from '../harness/own-transfer-fixture';
import { rebuildStoredBalances, testDb, TestLayer, testQueryService, testSeedService } from '../harness/test-context';

const convertByHand = Effect.fnUntraced(function* (id: number, accountId: number) {
    const transactionTransferService = yield* TransactionTransferService;
    const { type } = yield* testQueryService.fetchTransactionById(id);
    const params = { id, accountId, customExchangeRate: 0, feeEntries: [] };

    yield* rebuildStoredBalances;
    yield* type === TransactionTypeEnum.INCOME
        ? transactionTransferService.convertIncomeToTransfer(params)
        : transactionTransferService.convertExpenseToTransfer(params);
});

const changeAmount = (transactionId: number) =>
    testDb
        .update(TransactionEntryEntityTable)
        .set({ amount: 2 * AMOUNT })
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId))
        .pipe(Effect.andThen(rebuildStoredBalances));

const seedAccounts = Effect.gen(function* () {
    const seeded = yield* seedOwnTransferAccounts;
    const cash = yield* testSeedService.account({ title: 'Cash' });
    const allBalances = fetchLedgerBalances([seeded.fromAccount.id, seeded.toAccount.id, cash.id]).pipe(
        Effect.map(rows => rows.map(([, amount]) => amount))
    );

    return { ...seeded, allBalances, cash };
});

const seedMatchedIncome = Effect.gen(function* () {
    const seeded = yield* seedAccounts;
    const transfer = yield* seeded.expense();
    yield* convertByHand(transfer.id, seeded.toAccount.id);
    const income = yield* seeded.income();
    const [candidate] = yield* (yield* ConsolidationCandidateRepository).findExistingTransferIncomeDuplicateCandidates(null);
    expect(candidate).toMatchObject({ existingTransferId: transfer.id, duplicateTransactionId: income.id });

    return { ...seeded, candidate, income, transfer };
});

const seedMatchedExpense = Effect.gen(function* () {
    const seeded = yield* seedAccounts;
    const transfer = yield* testSeedService.directTransfer({
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId: seeded.fromAccount.id,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId: seeded.toAccount.id,
        targetAmount: AMOUNT,
        toIban: null
    });
    const expense = yield* seeded.expense();
    const [candidate] = yield* (yield* ConsolidationCandidateRepository).findManualTransferDuplicateCandidates(null);
    expect(candidate).toMatchObject({ existingTransferId: transfer.id, duplicateTransactionId: expense.id });

    return { ...seeded, candidate, expense };
});

const ScenarioLayer = TransactionTransferService.layer.pipe(Layer.provideMerge(TestLayer));

layer(ScenarioLayer)('consolidation/source-changed-after-match', it => {
    it.effect('merges an unchanged income into an expense converted by hand', () =>
        Effect.gen(function* () {
            const { balances, candidate } = yield* seedMatchedIncome;

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(candidate)).toBe(true);
            yield* rebuildStoredBalances;
            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'bank', isManual: false },
        { name: 'manual', isManual: true }
    ])('keeps a $name income that became a transfer', ({ isManual }) =>
        Effect.gen(function* () {
            const { allBalances, candidate, cash, income } = yield* seedMatchedIncome;
            if (isManual) {
                yield* testSeedService.updateTransaction(income.id, { externalId: null, externalSource: null });
            }
            yield* convertByHand(income.id, cash.id);

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(candidate)).toBe(false);
            expect(yield* allBalances).toEqual([-AMOUNT, 2 * AMOUNT, -AMOUNT]);
        })
    );

    it.effect('keeps an income that became a transfer from the same card', () =>
        Effect.gen(function* () {
            const { balances, candidate, fromAccount, income } = yield* seedMatchedIncome;
            yield* convertByHand(income.id, fromAccount.id);

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(candidate)).toBe(false);
            expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'income', changed: 'income', expected: [-AMOUNT, 3 * AMOUNT] },
        { name: 'transfer', changed: 'transfer', expected: [-2 * AMOUNT, 3 * AMOUNT] }
    ] as const)('does not merge with the old amount when the $name changed', ({ changed, expected }) =>
        Effect.gen(function* () {
            const seeded = yield* seedMatchedIncome;
            yield* changeAmount(seeded[changed].id);

            expect(
                yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(seeded.candidate)
            ).toBe(false);
            expect(yield* seeded.balances).toEqual(expected);
        })
    );

    it.effect('merges an unchanged bank expense into a manual transfer', () =>
        Effect.gen(function* () {
            const { balances, candidate } = yield* seedMatchedExpense;

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(candidate)).toBe(true);
            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect('keeps a bank expense that became a transfer to another account', () =>
        Effect.gen(function* () {
            const { allBalances, candidate, cash, expense } = yield* seedMatchedExpense;
            yield* convertByHand(expense.id, cash.id);

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(candidate)).toBe(false);
            expect(yield* allBalances).toEqual([-2 * AMOUNT, AMOUNT, AMOUNT]);
        })
    );

    it.effect('keeps a bank expense whose amount changed', () =>
        Effect.gen(function* () {
            const { balances, candidate, expense } = yield* seedMatchedExpense;
            yield* changeAmount(expense.id);

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferIncomeDuplicate(candidate)).toBe(false);
            expect(yield* balances).toEqual([-3 * AMOUNT, AMOUNT]);
        })
    );

    it.effect('keeps a bridge income that became a transfer after a chain matched it', () =>
        Effect.gen(function* () {
            const { bridgeIncome, directTransfer } = yield* seedNestedChainReclaimFixture();
            const cash = yield* testSeedService.account({ title: 'Cash' });
            const [candidate] = yield* (yield* ConsolidationCandidateRepository).findExistingTransferChainReclaimCandidates(null);
            expect(candidate).toMatchObject({ existingTransferId: directTransfer.id, bridgeIncomeTransactionId: bridgeIncome.id });
            yield* convertByHand(bridgeIncome.id, cash.id);

            expect(yield* (yield* ConsolidationRepairExecutorService).consolidateExistingTransferChainReclaim(candidate)).toBe(false);
            expect((yield* testQueryService.fetchTransactionById(bridgeIncome.id)).consolidationParentTransactionId).toBeNull();
        })
    );
});
