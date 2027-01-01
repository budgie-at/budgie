import { TransactionConsolidationTypeEnum, TransactionEntityTable } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
    expectSourcesRestored,
    expectSourceStateRestored,
    fetchSingleCanonicalId,
    snapshotSourceState
} from '../harness/consolidation-revert-audit';
import { AMOUNT, MINUTE, OPERATED_AT, seedOwnTransferAccounts } from '../harness/own-transfer-fixture';
import { expectSecondConsolidationRunStable, runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const FEE = AMOUNT / 10;

const ARRIVAL_ORDERS = [
    ['transfer', 'expense', 'income'],
    ['transfer', 'income', 'expense'],
    ['expense', 'income', 'transfer']
] as const;

const seedMergedRows = (order: (typeof ARRIVAL_ORDERS)[number]) =>
    Effect.gen(function* () {
        const { balances, expense, fromAccount, income, toAccount } = yield* seedOwnTransferAccounts;
        const { id: tagId } = yield* testSeedService.tag('Savings goal');
        const seedRow = {
            transfer: () =>
                testSeedService.directTransfer({
                    exchangeRate: 1,
                    operatedAt: OPERATED_AT,
                    sourceAccountId: fromAccount.id,
                    sourceAmount: AMOUNT,
                    sourceEntryExchangeRate: 1,
                    targetAccountId: toAccount.id,
                    targetAmount: AMOUNT,
                    toIban: null
                }),
            expense: () => expense('out-0', 0),
            income: () =>
                Effect.tap(income('in-0', 3 * MINUTE), ({ id }) =>
                    testSeedService.feeEntry(id, 'in-0-fee', { accountId: toAccount.id, amount: FEE })
                )
        };
        const rows = yield* Effect.forEach(order, type =>
            Effect.gen(function* () {
                const { id } = yield* seedRow[type]();

                yield* testDb
                    .update(TransactionEntityTable)
                    .set({ title: `Own ${type}`, comment: `Comment of ${type}` })
                    .where(eq(TransactionEntityTable.id, id));
                yield* testSeedService.transactionTag(id, tagId);

                const [snapshot] = yield* snapshotSourceState([id]);

                yield* rebuildStoredBalances;
                yield* runConsolidation();

                return { id, snapshot, type };
            })
        );

        return {
            balances,
            income: rows.filter(({ type }) => type === 'income'),
            ids: rows.map(({ id }) => id),
            snapshots: rows.map(({ snapshot }) => snapshot)
        };
    });

const separate = Effect.gen(function* () {
    const transactionService = yield* TransactionService;

    yield* transactionService.revertConsolidationByUser(yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR));
});

const expectStableRuns = expectSecondConsolidationRunStable().pipe(Effect.repeat({ times: 2 }));

layer(TestLayer)('consolidation/separate-manual-transfer-income', it => {
    it.effect.each(ARRIVAL_ORDERS.map(order => ({ order })))(
        'counts a hand-typed transfer and its bank expense once after the income is separated when the rows arrive as $order',
        ({ order }) =>
            Effect.gen(function* () {
                const { balances, ids, income, snapshots } = yield* seedMergedRows(order);

                expect(yield* balances).toEqual([-AMOUNT, AMOUNT - FEE]);

                yield* separate;

                const separated = [-AMOUNT, 2 * AMOUNT - FEE];

                expect(yield* balances).toEqual(separated);
                yield* expectStableRuns;
                expect(yield* balances).toEqual(separated);
                yield* expectSourcesRestored(income.map(({ id }) => id));
                yield* expectSourceStateRestored(income.map(({ snapshot }) => snapshot));
                expect(
                    yield* testQueryService.fetchTransactionById(
                        yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.TRANSFER_PAIR)
                    )
                ).toMatchObject({ title: 'Own transfer', comment: 'Comment of transfer' });

                yield* separate;
                yield* expectStableRuns;

                expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT - FEE]);
                yield* expectSourcesRestored(ids);
                yield* expectSourceStateRestored(snapshots);
            })
    );
});
