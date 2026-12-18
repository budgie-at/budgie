import { PRECISION, TransactionConsolidationTypeEnum } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { fetchSingleCanonicalId } from '../harness/consolidation-revert-audit';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const TRANSFER_PAIR_AMOUNT = 250 * PRECISION;
const SECOND_INCOME_OFFSET_MS = 10_000;

const consolidateAndSeparate = Effect.gen(function* () {
    const transactionService = yield* TransactionService;
    const transferMcc = yield* testQueryService.findMccByCode('4829');
    const pair = yield* testSeedService.amountTransferPair(TRANSFER_PAIR_AMOUNT, transferMcc.id);

    expect((yield* runConsolidation()).consolidated).toBe(1);
    yield* transactionService.revertConsolidationByUser(yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR));

    return { ...pair, transferMccId: transferMcc.id };
});

layer(TestLayer)('consolidation/user-separate-stays-separate', it => {
    it.effect('does not pair a user-separated transfer pair again', () =>
        Effect.gen(function* () {
            const { expense, income } = yield* consolidateAndSeparate;

            expect(yield* runConsolidation()).toMatchObject({ found: 0, consolidated: 0 });
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toHaveLength(0);
            expect((yield* testQueryService.fetchTransactionById(expense.id)).consolidationParentTransactionId).toBeNull();
            expect((yield* testQueryService.fetchTransactionById(income.id)).consolidationParentTransactionId).toBeNull();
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
});
