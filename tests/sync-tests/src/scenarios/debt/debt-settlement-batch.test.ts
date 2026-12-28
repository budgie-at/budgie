import { DatabaseSync } from 'node:sqlite';

import {
    AccountDebtTypeEnum,
    AccountEntityTable,
    AccountTypeEnum,
    BORROWING_CATEGORY_ID,
    CategorySourceEnum,
    CurrencyEnum,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    ExchangeRateEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    HistoricalExchangeRateEntityTable,
    PRECISION,
    SyncRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTypeEnum
} from '@budgie/contracts';
import { TransactionDebtSettlementService } from '@budgie/ledger';
import { describe, expect, it, vi } from '@effect/vitest';
import { asc, eq, gt, inArray } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { getErrorMessage } from '@rnw-community/shared';

import { fetchAccountBalance, seed, testDb, TestLayer } from '../../harness';
import { fetchBalanceAdjustments } from '../../harness/db/fetch-balance-adjustments';
import { requireInstrument } from '../../harness/db/require-instrument';
import { upsertCurrencyRate } from '../../harness/db/upsert-currency-rate';

const AMOUNT = 100 * PRECISION;
const FIRST_DAY = Date.UTC(2026, 5, 10);
const DAY_IN_MS = 86_400_000;
const SNAPSHOT_TABLES = ['transactions', 'transaction_entries', 'debt_events', 'account_balances', 'accounts', 'sync_outbox'];

const seedDebtAccount = (debtType: AccountDebtTypeEnum, instrumentId = 1) =>
    seed.account({ title: 'Batch debt', type: AccountTypeEnum.DEBT, debtType, targetBalance: 100 * AMOUNT, instrumentId });

const seedPayment = (accountId: number, day: number, input: Partial<Parameters<typeof seed.manualExpense>[0]> = {}) =>
    Effect.map(
        seed.manualExpense({ accountId, amount: AMOUNT, operatedAt: new Date(FIRST_DAY + day * DAY_IN_MS), categoryId: null, ...input }),
        ({ id }) => id
    );

const setCategory = (transactionId: number, categoryId: number, categorySource: CategorySourceEnum) =>
    testDb
        .update(TransactionEntryEntityTable)
        .set({ categoryId, categorySource })
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId));

const fetchCategories = (transactionIds: number[]) =>
    testDb
        .select({ categoryId: TransactionEntryEntityTable.categoryId, categorySource: TransactionEntryEntityTable.categorySource })
        .from(TransactionEntryEntityTable)
        .where(inArray(TransactionEntryEntityTable.transactionId, transactionIds))
        .orderBy(asc(TransactionEntryEntityTable.transactionId));

const attachMany = (transactionIds: number[], debtAccountId: number) =>
    Effect.flatMap(TransactionDebtSettlementService, service => service.attachMany(transactionIds, debtAccountId));

const snapshot = Effect.forEach(SNAPSHOT_TABLES, table => testDb.$client.unsafe(`SELECT * FROM ${table}`));

const expectFailureWithoutChanges = Effect.fnUntraced(function* (transactionIds: number[], debtAccountId: number, message: string) {
    const before = yield* snapshot;
    const exit = yield* Effect.exit(attachMany(transactionIds, debtAccountId));

    expect(Exit.isFailure(exit) ? getErrorMessage(Cause.squash(exit.cause)) : '').toContain(message);
    expect(yield* snapshot).toStrictEqual(before);
});

const countStatements = Effect.fnUntraced(function* (paymentCount: number, accountType: AccountTypeEnum = AccountTypeEnum.CASH) {
    const account = yield* seed.account({ type: accountType });
    const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT);
    const transactionIds = yield* Effect.forEach(
        Array.from({ length: paymentCount }, (_, day) => day),
        day => seedPayment(account.id, day, { type: TransactionTypeEnum.INCOME })
    );
    const prepareSpy = vi.spyOn(DatabaseSync.prototype, 'prepare');

    yield* attachMany([...transactionIds, transactionIds[0]], debt.id);

    const statementCount = prepareSpy.mock.calls.length;
    prepareSpy.mockRestore();

    expect(yield* fetchAccountBalance(debt.id)).toBe((100 - paymentCount) * AMOUNT);

    return statementCount;
});

describe('attaching a group of payments to one debt', () => {
    it.effect('runs as many statements for thirty payments as for three', () =>
        Effect.gen(function* () {
            expect(yield* countStatements(30)).toBe(yield* countStatements(3));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('checks a single payment once, with one more read for the balance of a deposit', () =>
        Effect.gen(function* () {
            expect(yield* countStatements(1, AccountTypeEnum.DEPOSIT)).toBe((yield* countStatements(1)) + 1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts, directs and categorizes every payment on its own and skips the ones that do not qualify', () =>
        Effect.gen(function* () {
            const { baseInstrument: euro } = yield* upsertCurrencyRate(CurrencyEnum.EUR, CurrencyEnum.USD, 1.25);
            const { id: ownCategoryId } = yield* seed.category('Own category');
            const { id: householdCategoryId } = yield* seed.category('Household borrowing');
            const dollarAccount = yield* seed.account();
            const euroAccount = yield* seed.account({ instrumentId: euro.id, syncZone: HOUSEHOLD_SYNC_ZONE });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);
            const otherDebt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);

            yield* testDb.$client.unsafe(
                `UPDATE categories SET sync_zone = ?, sync_id = (SELECT sync_id FROM categories WHERE id = ?) WHERE id = ?`,
                [HOUSEHOLD_SYNC_ZONE, BORROWING_CATEGORY_ID, householdCategoryId]
            );

            const euroExpense = yield* seedPayment(euroAccount.id, 3);
            const income = yield* seedPayment(dollarAccount.id, 1, { type: TransactionTypeEnum.INCOME, amount: 10 * AMOUNT });
            const ownExpense = yield* seedPayment(dollarAccount.id, 2, { categoryId: ownCategoryId });
            const guessedExpense = yield* seedPayment(dollarAccount.id, 4);
            const settled = yield* seedPayment(dollarAccount.id, 5);
            const split = yield* seedPayment(dollarAccount.id, 6, {
                entries: [
                    { amount: AMOUNT, categoryId: null },
                    { amount: AMOUNT, categoryId: null }
                ]
            });

            yield* setCategory(guessedExpense, ownCategoryId, CategorySourceEnum.AI);
            yield* attachMany([settled], otherDebt.id);
            yield* testDb.update(TransactionEntityTable).set({ updatedAt: new Date(0) });
            yield* attachMany([euroExpense, income, settled, ownExpense, split, guessedExpense, euroExpense], debt.id);

            const events = yield* testDb
                .select()
                .from(DebtEventEntityTable)
                .where(eq(DebtEventEntityTable.debtAccountId, debt.id))
                .orderBy(asc(DebtEventEntityTable.id));

            expect(events.map(event => [event.transactionId, event.direction, event.amount])).toStrictEqual([
                [euroExpense, DebtEventDirectionEnum.CLOSE, 1.25 * AMOUNT],
                [income, DebtEventDirectionEnum.OPEN, 10 * AMOUNT],
                [ownExpense, DebtEventDirectionEnum.CLOSE, AMOUNT],
                [guessedExpense, DebtEventDirectionEnum.CLOSE, AMOUNT]
            ]);
            expect(
                yield* testDb
                    .select({ id: TransactionEntityTable.id })
                    .from(TransactionEntityTable)
                    .where(gt(TransactionEntityTable.updatedAt, new Date(0)))
            ).toStrictEqual([euroExpense, income, ownExpense, guessedExpense].map(id => ({ id })));
            expect(yield* fetchCategories([euroExpense, income, ownExpense, guessedExpense, split])).toStrictEqual([
                { categoryId: householdCategoryId, categorySource: CategorySourceEnum.DEBT_SETTLEMENT },
                { categoryId: BORROWING_CATEGORY_ID, categorySource: CategorySourceEnum.DEBT_SETTLEMENT },
                { categoryId: ownCategoryId, categorySource: CategorySourceEnum.USER },
                { categoryId: BORROWING_CATEGORY_ID, categorySource: CategorySourceEnum.DEBT_SETTLEMENT },
                { categoryId: null, categorySource: CategorySourceEnum.USER },
                { categoryId: null, categorySource: CategorySourceEnum.USER }
            ]);
            expect(yield* fetchAccountBalance(debt.id)).toBe(-6.75 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('gives uncategorized installment payments the category of the plan', () =>
        Effect.gen(function* () {
            const { id: planCategoryId } = yield* seed.category('Plan');
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.INSTALLMENT);
            const paid = yield* seedPayment(account.id, 0, { categoryId: planCategoryId });
            const payments = yield* Effect.forEach([1, 2], day => seedPayment(account.id, day));

            yield* attachMany([paid], debt.id);
            yield* attachMany(payments, debt.id);

            expect(yield* fetchCategories(payments)).toStrictEqual(
                payments.map(() => ({ categoryId: planCategoryId, categorySource: CategorySourceEnum.DEBT_SETTLEMENT }))
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('applies the plan category after each installment that brings its own category', () =>
        Effect.gen(function* () {
            const { id: firstCategoryId } = yield* seed.category('First');
            const { id: lastCategoryId } = yield* seed.category('Last');
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.INSTALLMENT);
            const guessed = yield* seedPayment(account.id, 0);
            const first = yield* seedPayment(account.id, 1, { categoryId: firstCategoryId });
            const last = yield* seedPayment(account.id, 2, { categoryId: lastCategoryId });

            yield* setCategory(guessed, lastCategoryId, CategorySourceEnum.MCC_DEFAULT);
            yield* attachMany([guessed, first, last], debt.id);

            expect(yield* fetchCategories([guessed])).toStrictEqual([
                { categoryId: lastCategoryId, categorySource: CategorySourceEnum.DEBT_SETTLEMENT }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('dates the correction of a reconciled debt account from the first payment in the group', () =>
        Effect.gen(function* () {
            const syncRepository = yield* SyncRepository;
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT);
            const sync = yield* seed.sync({ accountId: debt.id });
            const later = yield* seedPayment(account.id, 5);
            const earlier = yield* seedPayment(account.id, 1);

            yield* syncRepository.update(sync.id, { reconciledAt: new Date(FIRST_DAY + 9 * DAY_IN_MS), reconciledBalance: AMOUNT });
            yield* attachMany([later, earlier], debt.id);

            const adjustments = yield* fetchBalanceAdjustments(debt.id);

            expect(adjustments.map(({ operatedAt }) => operatedAt.getTime())).toStrictEqual([FIRST_DAY + 5 * DAY_IN_MS - 1000]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports the payment that cannot be attached and keeps the ledger as it was', () =>
        Effect.gen(function* () {
            const zloty = yield* requireInstrument(CurrencyEnum.PLN);
            const account = yield* seed.account();
            const otherAccount = yield* seed.account();
            const archivedAccount = yield* seed.account();
            const unratedAccount = yield* seed.account({ instrumentId: zloty.id });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT);
            const payment = yield* seedPayment(account.id, 0);
            const nextPayment = yield* seedPayment(account.id, 2);
            const adjustment = yield* seedPayment(account.id, 1);
            const ownPayment = yield* seedPayment(debt.id, 1);
            const archivedPayment = yield* seedPayment(archivedAccount.id, 1);
            const unratedPayment = yield* seedPayment(unratedAccount.id, 1);

            yield* testDb.delete(ExchangeRateEntityTable);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ type: TransactionTypeEnum.ADJUSTMENT })
                .where(eq(TransactionEntityTable.id, adjustment));
            yield* testDb.update(AccountEntityTable).set({ deletedAt: new Date() }).where(eq(AccountEntityTable.id, archivedAccount.id));

            yield* expectFailureWithoutChanges([payment, 999_999], debt.id, 'Transaction not found');
            yield* expectFailureWithoutChanges([payment, adjustment], debt.id, 'Could not attach debt');
            yield* expectFailureWithoutChanges([payment, ownPayment], debt.id, 'Debt account cannot match transaction account');
            yield* expectFailureWithoutChanges([payment, archivedPayment], debt.id, 'not found');
            yield* expectFailureWithoutChanges([payment, unratedPayment], debt.id, 'Exchange rate not found');
            yield* expectFailureWithoutChanges([payment, nextPayment], otherAccount.id, 'Debt account not found');
            yield* testDb.$client.unsafe(
                "CREATE TRIGGER reject_balance BEFORE INSERT ON account_balances BEGIN SELECT RAISE(ABORT, 'balance rejected'); END"
            );
            yield* expectFailureWithoutChanges([payment, nextPayment], debt.id, '');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('checks a deposit after its own payment, before a later payment can fail', () =>
        Effect.gen(function* () {
            const pound = yield* requireInstrument(CurrencyEnum.GBP);
            const dollar = yield* requireInstrument(CurrencyEnum.USD);
            const euro = yield* requireInstrument(CurrencyEnum.EUR);
            const deposit = yield* seed.account({ type: AccountTypeEnum.DEPOSIT, instrumentId: pound.id });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT, pound.id);
            const ratedPayment = yield* seedPayment(deposit.id, 5);
            const unratedPayment = yield* seedPayment(deposit.id, 1);

            yield* testDb.delete(ExchangeRateEntityTable);
            yield* testDb.delete(HistoricalExchangeRateEntityTable);
            yield* testDb.insert(HistoricalExchangeRateEntityTable).values(
                [pound.id, dollar.id].map(sourceInstrumentId => ({
                    sourceInstrumentId,
                    targetInstrumentId: euro.id,
                    rateDate: '2026-06-14',
                    rate: 1.1
                }))
            );

            yield* expectFailureWithoutChanges([unratedPayment], debt.id, 'Exchange rate');
            yield* expectFailureWithoutChanges([ratedPayment, unratedPayment], debt.id, 'Deposit balance cannot become negative');
        }).pipe(Effect.provide(TestLayer))
    );
});
