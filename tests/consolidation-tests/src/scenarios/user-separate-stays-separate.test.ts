import {
    AccountEntityTable,
    AccountTypeEnum,
    HOUSEHOLD_SYNC_ZONE,
    PRECISION,
    RejectedGroupMemberSyncIdsSchema,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionRejectedGroupEntityTable
} from '@budgie/contracts';
import { TransactionService, TransferConsolidationService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { fetchSingleCanonicalId } from '../harness/consolidation-revert-audit';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const TRANSFER_PAIR_AMOUNT = 250 * PRECISION;
const SECOND_INCOME_OFFSET_MS = 10_000;
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

const seedAtmWithdrawal = Effect.gen(function* () {
    const atmMcc = yield* testQueryService.findMccByCode('6011');
    const card = yield* testSeedService.account({ title: 'Card', type: AccountTypeEnum.BANK_SYNC });

    yield* testSeedService.account({
        title: 'Cash',
        type: AccountTypeEnum.CASH,
        instrumentId: card.instrumentId,
        createdAt: new Date(Date.now() - 30 * DAY_MILLISECONDS)
    });

    return yield* testSeedService.bankPairExpense(
        { externalId: 'atm-withdrawal', operatedAt: new Date(Date.now() - DAY_MILLISECONDS) },
        { accountId: card.id, amount: 500 * PRECISION, mccCategoryId: atmMcc.id }
    );
});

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

    it.effect('records a Separate when the user deletes a merged transfer', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const transferMcc = yield* testQueryService.findMccByCode('4829');
            const { expense, income } = yield* testSeedService.amountTransferPair(TRANSFER_PAIR_AMOUNT, transferMcc.id);

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* transactionService.deleteById(yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR));

            expect(yield* runConsolidation()).toMatchObject({ found: 0, consolidated: 0 });
            expect((yield* testQueryService.fetchTransactionById(expense.id)).consolidationParentTransactionId).toBeNull();
            expect((yield* testQueryService.fetchTransactionById(income.id)).consolidationParentTransactionId).toBeNull();
        })
    );

    it.effect('never merges a separated ATM withdrawal again', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const transferConsolidationService = yield* TransferConsolidationService;
            const withdrawal = yield* seedAtmWithdrawal;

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
});
