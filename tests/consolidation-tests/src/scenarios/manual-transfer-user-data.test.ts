import { ConsolidationCoordinatorService } from '@budgie/consolidation';
import {
    PRECISION,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTagsRepository,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { AMOUNT, OPERATED_AT, seedOwnTransferAccounts } from '../harness/own-transfer-fixture';
import { expectSecondConsolidationRunStable, runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer, unconsolidateById } from '../harness/test-context';

const ARRIVAL_ORDERS = [
    ['transfer', 'expense'],
    ['transfer', 'income'],
    ['transfer', 'expense', 'income'],
    ['transfer', 'income', 'expense'],
    ['expense', 'transfer', 'income'],
    ['income', 'transfer', 'expense'],
    ['expense', 'income', 'transfer']
] as const;

const consolidateNewRow = Effect.andThen(rebuildStoredBalances, runConsolidation());

const seedFee = (transactionId: number, accountId: number, amount: number) =>
    testDb.insert(TransactionEntryEntityTable).values({ accountId, amount, transactionId, type: TransactionEntryTypeEnum.FEE });

const updateTransaction = (id: number, input: Partial<typeof TransactionEntityTable.$inferInsert>) =>
    testDb.update(TransactionEntityTable).set(input).where(eq(TransactionEntityTable.id, id));

const fetchParentId = (id: number) =>
    testQueryService.fetchTransactionById(id).pipe(Effect.map(transaction => transaction.consolidationParentTransactionId ?? 0));

const readUserData = Effect.fnUntraced(function* (id: number) {
    const tags = yield* (yield* TransactionTagsRepository).findByTransactionId(id);

    return { comment: (yield* testQueryService.fetchTransactionById(id)).comment, tagIds: tags.map(tag => tag.tagId) };
});

const seedRows = Effect.gen(function* () {
    const { balances, expense, fromAccount, income, toAccount } = yield* seedOwnTransferAccounts;
    const transfer = () =>
        testSeedService.directTransfer({
            exchangeRate: 1,
            operatedAt: OPERATED_AT,
            sourceAccountId: fromAccount.id,
            sourceAmount: AMOUNT,
            sourceEntryExchangeRate: 1,
            targetAccountId: toAccount.id,
            targetAmount: AMOUNT,
            toIban: null
        });

    return { accounts: { expense: fromAccount, income: toAccount }, balances, rows: { expense, income, transfer } };
});

layer(TestLayer)('consolidation/manual-transfer-user-data', it => {
    it.effect.each(ARRIVAL_ORDERS.map(order => ({ order })))(
        'counts an edited manual transfer once and shows its comment and tags when the rows arrive as $order',
        ({ order }) =>
            Effect.gen(function* () {
                const { balances, rows } = yield* seedRows;
                const { id: tagId } = yield* testSeedService.tag('Savings goal');
                const userData = { comment: 'For the holidays', tagIds: [tagId] };
                const ids = yield* Effect.forEach(order, row =>
                    Effect.gen(function* () {
                        const { id } = yield* rows[row]();

                        if (row === 'transfer') {
                            yield* updateTransaction(id, { comment: userData.comment, updatedBy: TransactionUpdatedByEnum.USER });
                            yield* testSeedService.transactionTag(id, tagId);
                        }

                        yield* consolidateNewRow;

                        return id;
                    })
                );
                const manualId = ids[order.findIndex(row => row === 'transfer')];
                const mergedId = yield* fetchParentId(manualId);

                expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
                expect(new Set(yield* Effect.forEach(ids, fetchParentId))).toEqual(new Set([mergedId]));
                expect(yield* readUserData(mergedId)).toEqual(userData);
                yield* expectSecondConsolidationRunStable();

                yield* unconsolidateById(mergedId);

                expect(yield* readUserData(manualId)).toEqual(userData);
            })
    );

    it.effect('leaves a merged transfer alone after the user edited it', () =>
        Effect.gen(function* () {
            const { rows } = yield* seedRows;
            const { id } = yield* rows.transfer();
            yield* rows.expense();
            yield* consolidateNewRow;
            yield* updateTransaction(yield* fetchParentId(id), { updatedBy: TransactionUpdatedByEnum.USER });
            const income = yield* rows.income();

            yield* consolidateNewRow;

            expect(yield* fetchParentId(income.id)).toBe(0);
        })
    );

    it.effect.each(ARRIVAL_ORDERS.flatMap(order => [1, 1.5].map(bankFee => ({ bankFee, order }))))(
        'counts the bank fee of $bankFee once next to a typed fee of 1 when the rows arrive as $order',
        ({ bankFee, order }) =>
            Effect.gen(function* () {
                const { accounts, balances, rows } = yield* seedRows;
                const ids = yield* Effect.forEach(order, row =>
                    Effect.gen(function* () {
                        const { id } = yield* rows[row]();

                        yield* row === 'transfer'
                            ? Effect.forEach([accounts.expense, accounts.income], account => seedFee(id, account.id, PRECISION))
                            : seedFee(id, accounts[row].id, bankFee * PRECISION);
                        yield* consolidateNewRow;

                        return id;
                    })
                );
                const arrived = new Set<string>(order);
                const expected = [
                    -AMOUNT - (arrived.has('expense') ? bankFee : 1) * PRECISION,
                    AMOUNT - (arrived.has('income') ? bankFee : 1) * PRECISION
                ];
                const mergedId = yield* fetchParentId(ids[0]);

                expect(yield* balances).toEqual(expected);
                expect(yield* Effect.flatMap(ConsolidationCoordinatorService, service => service.repairMissingTransferFees())).toBe(0);
                expect(yield* balances).toEqual(expected);

                yield* unconsolidateById(mergedId);

                const entries = yield* Effect.forEach(ids, id => testQueryService.fetchEntriesByTransactionId(id));
                expect(entries.flat().filter(entry => entry.type === TransactionEntryTypeEnum.FEE)).toHaveLength(order.length + 1);
            })
    );
});
