import {
    AccountTypeEnum,
    ExternalSourceEnum,
    PRECISION,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionTypeEnum,
    UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID
} from '@budgie/contracts';
import { AccountBalanceIncrementalService, TransactionService, TransferConsolidationService } from '@budgie/ledger';
import { OwnTransferRepairService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { requireInstrument, seed, seedOwnMonobankTransferExpense, TestLayer, testDb, testQueryService } from '../../harness';

const operatedAt = new Date('2026-05-01T12:00:00Z');
const OTHER_INCOME_OFFSET_MS = 10_000;
const UNTRACKED_TRANSFER_AMOUNT = 300 * PRECISION;
const HINTED_FEE_EXPENSE_AMOUNT = 1000 * PRECISION;
const HINTED_FEE_INCOME_AMOUNT = 960 * PRECISION;

const addIncome = (accountId: number, externalId: string, offsetMs = 0) =>
    Effect.gen(function* () {
        const income = yield* seed.bankPairIncome(
            { operatedAt: new Date(operatedAt.getTime() + offsetMs), externalId },
            { accountId, amount: 50_000_000 }
        );
        yield* seed.updateTransaction(income.id, { externalSource: ExternalSourceEnum.MONOBANK });

        return income;
    });

const pairAndSeparate = Effect.gen(function* () {
    const repair = yield* OwnTransferRepairService;
    const transactionService = yield* TransactionService;
    const { target, expense } = yield* seedOwnMonobankTransferExpense(operatedAt);
    const income = yield* addIncome(target.id, 'incoming');

    expect(yield* repair.repair()).toBe(1);
    const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
    yield* transactionService.revertConsolidationByUser(canonical.id);

    return { repair, target, expense, income };
});

const seedUntrackedTransfer = (sourceAccountId: number, targetAccountId: number, externalId: string) =>
    Effect.gen(function* () {
        const transfer = yield* seed.directTransfer({
            sourceAccountId,
            targetAccountId,
            sourceAmount: UNTRACKED_TRANSFER_AMOUNT,
            targetAmount: UNTRACKED_TRANSFER_AMOUNT,
            exchangeRate: 1,
            sourceEntryExchangeRate: 1,
            operatedAt,
            toIban: null
        });

        yield* testDb
            .update(TransactionEntityTable)
            .set({ externalSource: ExternalSourceEnum.ENABLE_BANKING, externalId })
            .where(eq(TransactionEntityTable.id, transfer.id));

        return transfer;
    });

const seedPrivatbankCardTransfer = Effect.gen(function* () {
    const uah = yield* requireInstrument('UAH');
    const transferMcc = yield* testQueryService.findMccByCode('4829');
    const [source, target] = yield* Effect.forEach(['0356', '5524'], suffix =>
        seed.bankSyncAccount(`Privatbank ${suffix}`, ExternalSourceEnum.PRIVATBANK, `UA1111111${suffix}`, uah.id)
    );
    const expense = yield* seed.bankPairExpense(
        { operatedAt, externalId: 'privatbank-own-expense' },
        { accountId: source.id, amount: HINTED_FEE_EXPENSE_AMOUNT, mccCategoryId: transferMcc.id }
    );
    const income = yield* seed.bankPairIncome(
        { operatedAt: new Date(operatedAt.getTime() + 30_000), externalId: 'privatbank-own-income' },
        { accountId: target.id, amount: HINTED_FEE_INCOME_AMOUNT, mccCategoryId: transferMcc.id }
    );

    yield* seed.updateTransaction(expense.id, { title: 'На свою картку *5524', externalSource: ExternalSourceEnum.PRIVATBANK });
    yield* seed.updateTransaction(income.id, { title: 'Зі своєї картки *0356', externalSource: ExternalSourceEnum.PRIVATBANK });
    yield* Effect.flatMap(AccountBalanceIncrementalService, service => service.updateAllBalances(true));

    return { expense, income };
});

describe('account/own-transfer-user-separate', () => {
    it.effect('does not repair a user-separated pair back into a transfer', () =>
        Effect.gen(function* () {
            const { repair, expense, income } = yield* pairAndSeparate;

            expect(yield* repair.repair()).toBe(0);
            expect(yield* repair.repair()).toBe(0);
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toHaveLength(0);
            expect(yield* testQueryService.findTransactionById(expense.id)).toMatchObject({
                type: TransactionTypeEnum.EXPENSE,
                consolidationParentTransactionId: null
            });
            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.INCOME);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('still repairs a separated transaction with a different counterpart', () =>
        Effect.gen(function* () {
            const { repair, target, expense, income } = yield* pairAndSeparate;
            const otherIncome = yield* addIncome(target.id, 'incoming-other', OTHER_INCOME_OFFSET_MS);

            expect(yield* repair.repair()).toBe(1);

            const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            expect((yield* testQueryService.findTransactionById(expense.id)).consolidationParentTransactionId).toBe(canonical.id);
            expect((yield* testQueryService.findTransactionById(otherIncome.id)).consolidationParentTransactionId).toBe(canonical.id);
            expect((yield* testQueryService.findTransactionById(income.id)).consolidationParentTransactionId).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs an untracked transfer with its only remaining counterpart when the other one was separated', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const uah = yield* requireInstrument('UAH');
            const [bankA, bankB, bankC] = yield* Effect.forEach(['A', 'B', 'C'], name =>
                seed.bankSyncAccount(`Bank ${name}`, ExternalSourceEnum.ENABLE_BANKING, `UA-UNTRACKED-${name}`, uah.id)
            );
            const untracked = yield* seed.account({
                title: 'Untracked own account',
                externalId: UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID,
                instrumentId: uah.id,
                type: AccountTypeEnum.BANK,
                isActive: false,
                includeInNetWorth: false
            });
            const outgoing = yield* seedUntrackedTransfer(bankA.id, untracked.id, 'eb-outgoing');
            const separated = yield* seedUntrackedTransfer(untracked.id, bankB.id, 'eb-separated');
            const incoming = yield* seedUntrackedTransfer(untracked.id, bankC.id, 'eb-incoming');

            yield* seed.rejectedGroup([outgoing.id, separated.id]);
            yield* Effect.flatMap(AccountBalanceIncrementalService, service => service.updateAllBalances(true));

            expect(yield* repair.repair()).toBe(1);
            const parentId = (yield* testQueryService.findTransactionById(outgoing.id)).consolidationParentTransactionId;

            expect(parentId).not.toBeNull();
            expect((yield* testQueryService.findTransactionById(incoming.id)).consolidationParentTransactionId).toBe(parentId);
            expect((yield* testQueryService.findTransactionById(separated.id)).consolidationParentTransactionId).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a separated PrivatBank fee transfer separate instead of moving both legs to the untracked account', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const transactionService = yield* TransactionService;
            const { expense, income } = yield* seedPrivatbankCardTransfer;

            expect((yield* Effect.flatMap(TransferConsolidationService, service => service.consolidate(null))).consolidated).toBe(1);
            const [canonical] = yield* testQueryService.fetchCanonicalsOfType(
                TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER
            );
            yield* transactionService.revertConsolidationByUser(canonical.id);

            expect(yield* repair.repair()).toBe(0);
            expect(yield* testQueryService.findTransactionById(expense.id)).toMatchObject({
                type: TransactionTypeEnum.EXPENSE,
                consolidationParentTransactionId: null
            });
            expect(yield* testQueryService.findTransactionById(income.id)).toMatchObject({
                type: TransactionTypeEnum.INCOME,
                consolidationParentTransactionId: null
            });
        }).pipe(Effect.provide(TestLayer))
    );
});
