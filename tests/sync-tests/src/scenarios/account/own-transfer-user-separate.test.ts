import { ExternalSourceEnum, TransactionConsolidationTypeEnum, TransactionTypeEnum } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { OwnTransferRepairService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { seed, seedOwnMonobankTransferExpense, TestLayer, testQueryService } from '../../harness';

const operatedAt = new Date('2026-05-01T12:00:00Z');
const OTHER_INCOME_OFFSET_MS = 10_000;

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
});
