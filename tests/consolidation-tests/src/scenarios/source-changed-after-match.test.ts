import { vi } from 'bun:test';

import { ConsolidationCoordinatorService } from '@budgie/consolidation';
import { TransactionEntityTable, TransactionEntryEntityTable, TransactionTypeEnum } from '@budgie/contracts';
import { TransactionTransferService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq, isNotNull } from 'drizzle-orm';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import { seedNestedChainReclaimFixture } from '../harness/chain-reclaim-fixture';
import { fetchLedgerBalances } from '../harness/consolidation-revert-audit';
import { AMOUNT, MINUTE, OPERATED_AT, SECOND, seedOwnTransferAccounts } from '../harness/own-transfer-fixture';
import { rebuildStoredBalances, testDb, TestLayer, testQueryService, testSeedService } from '../harness/test-context';

const HOUR = 60 * MINUTE;

const findMerged = testDb
    .select({ id: TransactionEntityTable.id })
    .from(TransactionEntityTable)
    .where(isNotNull(TransactionEntityTable.consolidationParentTransactionId));

const mergeWithChangeAfterMatch = Effect.fnUntraced(function* <E, R>(change: Effect.Effect<unknown, E, R>, isAfterFirstBatch = false) {
    const coordinator = yield* ConsolidationCoordinatorService;
    const clock = yield* Clock.Clock;
    const changeOnce = yield* Effect.cached(Effect.orDie(Effect.provideContext(change, yield* Effect.context<R>())));

    const changeWhenDue = Effect.flatMap(Effect.orDie(findMerged), merged =>
        !isAfterFirstBatch || isNotEmptyArray(merged) ? changeOnce : Effect.void
    );

    yield* Effect.acquireRelease(
        Effect.sync(() => vi.spyOn(clock, 'sleep').mockReturnValue(changeWhenDue)),
        sleep => Effect.sync(() => void sleep.mockRestore())
    );

    return yield* coordinator.consolidate();
}, Effect.scoped);

const convertByHand = Effect.fnUntraced(function* (id: number, accountId: number) {
    const transactionTransferService = yield* TransactionTransferService;
    const { type } = yield* testQueryService.fetchTransactionById(id);
    const params = { id, accountId, customExchangeRate: 0, feeEntries: [] };

    yield* rebuildStoredBalances;
    yield* type === TransactionTypeEnum.INCOME
        ? transactionTransferService.convertIncomeToTransfer(params)
        : transactionTransferService.convertExpenseToTransfer(params);
});

const changeEntry = (
    transactionId: number,
    values: Partial<Pick<typeof TransactionEntryEntityTable.$inferInsert, 'accountId' | 'amount'>>
) =>
    testDb
        .update(TransactionEntryEntityTable)
        .set(values)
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

const seedTransferWithIncome = Effect.gen(function* () {
    const seeded = yield* seedAccounts;
    const transfer = yield* seeded.expense();
    yield* convertByHand(transfer.id, seeded.toAccount.id);
    const income = yield* seeded.income();

    return { ...seeded, income, transfer };
});

const seedTransferWithExpense = Effect.gen(function* () {
    const seeded = yield* seedAccounts;
    yield* testSeedService.directTransfer({
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId: seeded.fromAccount.id,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId: seeded.toAccount.id,
        targetAmount: AMOUNT,
        toIban: null
    });

    return { ...seeded, expense: yield* seeded.expense() };
});

const ScenarioLayer = TransactionTransferService.layer.pipe(Layer.provideMerge(TestLayer));

layer(ScenarioLayer)('consolidation/source-changed-after-match', it => {
    it.effect('merges an unchanged income although something else was written after the match', () =>
        Effect.gen(function* () {
            const { balances } = yield* seedTransferWithIncome;

            expect(yield* mergeWithChangeAfterMatch(testSeedService.account({ title: 'Wallet' }))).toMatchObject({
                consolidated: 1
            });
            yield* rebuildStoredBalances;
            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'bank', isManual: false },
        { name: 'manual', isManual: true }
    ])('keeps a $name income that became a transfer', ({ isManual }) =>
        Effect.gen(function* () {
            const { allBalances, cash, income } = yield* seedTransferWithIncome;
            if (isManual) {
                yield* testSeedService.updateTransaction(income.id, { externalId: null, externalSource: null });
            }

            expect(yield* mergeWithChangeAfterMatch(convertByHand(income.id, cash.id))).toMatchObject({ consolidated: 0 });
            expect(yield* allBalances).toEqual([-AMOUNT, 2 * AMOUNT, -AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'bank', isManual: false },
        { name: 'manual', isManual: true }
    ])('keeps a $name income that became a transfer from the same card', ({ isManual }) =>
        Effect.gen(function* () {
            const { balances, fromAccount, income } = yield* seedTransferWithIncome;
            if (isManual) {
                yield* testSeedService.updateTransaction(income.id, { externalId: null, externalSource: null });
            }

            expect(yield* mergeWithChangeAfterMatch(convertByHand(income.id, fromAccount.id))).toMatchObject({ consolidated: 0 });
            expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'income', changed: 'income', expected: [-AMOUNT, 3 * AMOUNT] },
        { name: 'transfer', changed: 'transfer', expected: [-2 * AMOUNT, 3 * AMOUNT] }
    ] as const)('does not merge with the old amount when the $name changed', ({ changed, expected }) =>
        Effect.gen(function* () {
            const seeded = yield* seedTransferWithIncome;

            expect(yield* mergeWithChangeAfterMatch(changeEntry(seeded[changed].id, { amount: 2 * AMOUNT }))).toMatchObject({
                consolidated: 0
            });
            expect(yield* seeded.balances).toEqual(expected);
        })
    );

    it.effect('keeps a bank expense that became a transfer to another account', () =>
        Effect.gen(function* () {
            const { allBalances, cash, expense } = yield* seedTransferWithExpense;

            expect(yield* mergeWithChangeAfterMatch(convertByHand(expense.id, cash.id))).toMatchObject({ consolidated: 0 });
            expect(yield* allBalances).toEqual([-2 * AMOUNT, AMOUNT, AMOUNT]);
        })
    );

    it.effect('keeps an income whose expense became a transfer to another account', () =>
        Effect.gen(function* () {
            const { allBalances, cash, expense, income } = yield* seedAccounts;
            const { id } = yield* expense();
            yield* income();

            expect(yield* mergeWithChangeAfterMatch(convertByHand(id, cash.id))).toMatchObject({ consolidated: 0 });
            expect(yield* allBalances).toEqual([-AMOUNT, AMOUNT, AMOUNT]);
        })
    );

    it.effect.each([
        { moment: 'before the first batch', isAfterFirstBatch: false },
        { moment: 'after the first batch', isAfterFirstBatch: true }
    ])('checks the later batches of a long list again when a payment changes $moment', ({ isAfterFirstBatch }) =>
        Effect.gen(function* () {
            const { allBalances, cash, expense, income } = yield* seedAccounts;
            const pairs = yield* Effect.forEach(
                Array.from({ length: 26 }, (_, index) => index),
                index => Effect.all([expense(`out-${index}`, index * HOUR), income(`in-${index}`, index * HOUR + SECOND)])
            );
            const incomeIds = pairs.map(([, { id }]) => id);
            const lastIncomeId = Math.max(...incomeIds);

            const result = yield* mergeWithChangeAfterMatch(convertByHand(lastIncomeId, cash.id), isAfterFirstBatch);

            expect(result).toMatchObject({ consolidated: 25 });
            expect(yield* allBalances).toEqual([-26 * AMOUNT, 26 * AMOUNT, -AMOUNT]);
        })
    );

    it.effect('keeps a bridge income whose amount changed after a chain matched it', () =>
        Effect.gen(function* () {
            const { bridgeIncome } = yield* seedNestedChainReclaimFixture();

            yield* mergeWithChangeAfterMatch(changeEntry(bridgeIncome.id, { amount: 2 * AMOUNT }));
            expect((yield* testQueryService.fetchTransactionById(bridgeIncome.id)).consolidationParentTransactionId).toBeNull();
        })
    );
});
