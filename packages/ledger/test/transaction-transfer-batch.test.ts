import {
    AccountBalanceRepository,
    AccountTypeEnum,
    Db,
    SyncEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';

import { AccountBalanceIncrementalService } from '../src/account/service/account-balance-incremental.service';
import { TransactionTransferBatchService } from '../src/transaction/service/transaction-transfer-batch.service';

import { seed, TestLayer } from './ledger-test-layer';

const BatchTestLayer = TransactionTransferBatchService.layer.pipe(Layer.provideMerge(TestLayer));

const operatedAt = new Date('2026-06-02T12:00:00.000Z');
const beforeOperatedAt = new Date(operatedAt.getTime() - 1_000);
const amount = convertToMicroUnits(10);

const seedIncomeAndExpense = (targetType: AccountTypeEnum) =>
    Effect.gen(function* () {
        const testSeedService = yield* seed;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const [source, target] = yield* Effect.forEach([AccountTypeEnum.BANK, targetType], type => testSeedService.account({ type }));
        const [expense, income] = yield* Effect.forEach([TransactionTypeEnum.EXPENSE, TransactionTypeEnum.INCOME] as const, type =>
            testSeedService.manualExpense({ accountId: source.id, amount, operatedAt, type })
        );
        yield* accountBalanceIncrementalService.updateBalancesByAccountIds([source.id, target.id]);

        return { testSeedService, source, target, expense, income };
    });

const seedReconciledTarget = Effect.gen(function* () {
    const db = yield* Db;
    const { testSeedService, target, expense, income } = yield* seedIncomeAndExpense(AccountTypeEnum.BANK);
    yield* testSeedService.sync({ accountId: target.id });

    return {
        target,
        expense,
        income,
        reconcile: (reconciledAt: Date, reconciledBalance: number) => db.update(SyncEntityTable).set({ reconciledAt, reconciledBalance })
    };
});

const convert = (transactionIds: readonly number[], targetAccountId: number) =>
    Effect.flatMap(TransactionTransferBatchService, service =>
        service.convertToFirstTransferAccount(new Map(transactionIds.map(transactionId => [transactionId, [targetAccountId]])))
    );

const isRefused = (transactionIds: readonly number[], targetAccountId: number) =>
    convert(transactionIds, targetAccountId).pipe(
        Effect.as(false),
        Effect.catchTag('TransferBatchOrderDependentError', () => Effect.succeed(true))
    );

const isRolledBack = (transactionIds: readonly number[], targetAccountId: number) =>
    Effect.map(Effect.exit(convert(transactionIds, targetAccountId)), Exit.hasDies);

const readTypes = (transactionIds: readonly number[]) =>
    Effect.gen(function* () {
        const transactionRepository = yield* TransactionRepository;
        const transactions = yield* transactionRepository.findByIds([...transactionIds]);

        return transactions.map(({ type }) => type);
    });

describe('TransactionTransferBatchService', () => {
    it.effect('refuses without writing when one step overdraws the deposit, and converts when the order keeps it covered', () =>
        Effect.gen(function* () {
            const { target, expense, income } = yield* seedIncomeAndExpense(AccountTypeEnum.DEPOSIT);

            expect(yield* isRefused([income.id, expense.id], target.id)).toBe(true);
            expect(yield* readTypes([expense.id, income.id])).toEqual([TransactionTypeEnum.EXPENSE, TransactionTypeEnum.INCOME]);
            expect(yield* convert([expense.id, income.id], target.id)).toEqual([expense.id, income.id]);
        }).pipe(Effect.provide(BatchTestLayer))
    );

    it.effect('refuses only when the target balance reconciled with the bank would be rebased by each step', () =>
        Effect.gen(function* () {
            const { target, expense, income, reconcile } = yield* seedReconciledTarget;

            yield* reconcile(operatedAt, 0);
            const isRefusedBeforeAnchor = yield* isRefused([expense.id, income.id], target.id);
            yield* reconcile(beforeOperatedAt, 0);
            const convertedAfterAnchor = yield* convert([expense.id, income.id], target.id);

            expect(isRefusedBeforeAnchor).toBe(true);
            expect(convertedAfterAnchor).toHaveLength(2);
        }).pipe(Effect.provide(BatchTestLayer))
    );

    it.effect('rolls back while the target balance is already out of step with the bank', () =>
        Effect.gen(function* () {
            const { target, expense, income, reconcile } = yield* seedReconciledTarget;
            yield* reconcile(beforeOperatedAt, amount);

            expect(yield* isRolledBack([expense.id, income.id], target.id)).toBe(true);
        }).pipe(Effect.provide(BatchTestLayer))
    );

    it.effect('refuses a payment whose entry is booked on another account or against its direction', () =>
        Effect.gen(function* () {
            const db = yield* Db;
            const { testSeedService, source, target, expense } = yield* seedIncomeAndExpense(AccountTypeEnum.BANK);
            const stray = yield* testSeedService.account({ type: AccountTypeEnum.BANK });

            yield* db.update(TransactionEntryEntityTable).set({ accountId: stray.id });
            const isRefusedOnAnotherAccount = yield* isRefused([expense.id], target.id);
            yield* db.update(TransactionEntryEntityTable).set({ accountId: source.id, type: TransactionEntryTypeEnum.DEBIT });
            const isRefusedAgainstDirection = yield* isRefused([expense.id], target.id);
            yield* db.update(TransactionEntryEntityTable).set({ type: TransactionEntryTypeEnum.CREDIT });

            expect(isRefusedOnAnotherAccount).toBe(true);
            expect(isRefusedAgainstDirection).toBe(true);
            expect(yield* convert([expense.id], target.id)).toEqual([expense.id]);
        }).pipe(Effect.provide(BatchTestLayer))
    );

    it.effect('never converts to or from a debt account and takes the next target', () =>
        Effect.gen(function* () {
            const { testSeedService, target, expense } = yield* seedIncomeAndExpense(AccountTypeEnum.CASH);
            const debt = yield* testSeedService.account({ type: AccountTypeEnum.DEBT });
            const debtPayment = yield* testSeedService.manualExpense({ accountId: debt.id, amount, operatedAt });
            const convertToFirst = Effect.flatMap(TransactionTransferBatchService, service =>
                service.convertToFirstTransferAccount(new Map([expense.id, debtPayment.id].map(id => [id, [debt.id, target.id]])))
            );

            expect(yield* convertToFirst).toEqual([expense.id]);
            const transactionRepository = yield* TransactionRepository;
            const [converted, kept] = yield* transactionRepository.findByIds([expense.id, debtPayment.id]);

            expect(converted).toMatchObject({ type: TransactionTypeEnum.TRANSFER, toAccountId: target.id });
            expect(kept.type).toBe(TransactionTypeEnum.EXPENSE);
        }).pipe(Effect.provide(BatchTestLayer))
    );

    it.effect.each([AccountTypeEnum.BANK, AccountTypeEnum.CRYPTO_SYNC])(
        'rolls back when a balance differs from the plan of a %s target',
        targetType =>
            Effect.gen(function* () {
                const db = yield* Db;
                const { source, target, expense, income } = yield* seedIncomeAndExpense(targetType);
                const readBalances = Effect.flatMap(AccountBalanceRepository, repository =>
                    repository.getByAccountIds([source.id, target.id])
                );
                const balances = yield* readBalances;
                yield* db.$client.unsafe(
                    `CREATE TRIGGER skew_entry AFTER INSERT ON transaction_entries WHEN NEW.type = 'DEBIT' BEGIN UPDATE transaction_entries SET amount = amount + 1 WHERE id = NEW.id; END`
                );

                expect(yield* isRolledBack([expense.id], target.id)).toBe(true);
                expect(yield* readTypes([expense.id, income.id])).toEqual([TransactionTypeEnum.EXPENSE, TransactionTypeEnum.INCOME]);
                expect(yield* readBalances).toEqual(balances);
            }).pipe(Effect.provide(BatchTestLayer))
    );
});
