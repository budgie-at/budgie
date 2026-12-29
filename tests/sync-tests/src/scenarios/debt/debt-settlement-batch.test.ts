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
    DebtEventSourceEnum,
    ExchangeRateEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    HistoricalExchangeRateEntityTable,
    PERSONAL_SYNC_ZONE,
    PRECISION,
    SyncOutboxEntityTable,
    SyncOutboxOperationEnum,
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

import { isDefined } from '@rnw-community/shared';

import { fetchAccountBalance, seed, testDb, TestLayer } from '../../harness';
import { fetchBalanceAdjustments } from '../../harness/db/fetch-balance-adjustments';
import { requireInstrument } from '../../harness/db/require-instrument';
import { upsertCurrencyRate } from '../../harness/db/upsert-currency-rate';

const AMOUNT = 100 * PRECISION;
const FIRST_DAY = Date.UTC(2026, 5, 10);
const DAY_IN_MS = 86_400_000;
const WRITES_PER_PAYMENT = 3;
const MAX_SHARED_STATEMENTS = 25;
const PAIRED_WRITE = /^(?:insert into|update) "(debt_events|transactions|transaction_entries)"/u;
const SNAPSHOT_TABLES = ['transactions', 'transaction_entries', 'debt_events', 'account_balances', 'accounts', 'bank_syncs', 'sync_outbox'];

const DEBT_EVENT_COLUMNS =
    '["amount","base_amount","base_exchange_rate","base_instrument_id","created_at","debt_account_id","deleted_at","direction","operated_at","source","transaction_entry_id","transaction_id","updated_at"]';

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

    expect(Exit.isFailure(exit)).toBe(true);
    expect(Exit.isFailure(exit) ? Cause.pretty(exit.cause) : '').toContain(message);
    expect(yield* snapshot).toStrictEqual(before);
});

const fetchEvents = (debtAccountId: number) =>
    testDb
        .select()
        .from(DebtEventEntityTable)
        .where(eq(DebtEventEntityTable.debtAccountId, debtAccountId))
        .orderBy(asc(DebtEventEntityTable.id));

const insertEuroRates = (rateDate: string, rates: readonly (readonly [number, number])[]) =>
    Effect.gen(function* () {
        const euro = yield* requireInstrument(CurrencyEnum.EUR);

        yield* testDb
            .insert(HistoricalExchangeRateEntityTable)
            .values(rates.map(([sourceInstrumentId, rate]) => ({ sourceInstrumentId, targetInstrumentId: euro.id, rateDate, rate })));
    });

const reconcile = Effect.fnUntraced(function* (accountId: number, reconciledAt: Date = new Date(FIRST_DAY + 9 * DAY_IN_MS)) {
    const syncRepository = yield* SyncRepository;
    const sync = yield* seed.sync({ accountId });

    yield* syncRepository.update(sync.id, { reconciledAt, reconciledBalance: AMOUNT });
});

const countStatements = Effect.fnUntraced(function* (
    paymentCount: number,
    accountType: AccountTypeEnum = AccountTypeEnum.CASH,
    reconciledInstrumentId: number | null = null
) {
    const account = yield* seed.account({ type: accountType, instrumentId: reconciledInstrumentId ?? 1 });
    const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT);
    const transactionIds = yield* Effect.forEach(
        Array.from({ length: paymentCount }, (_, day) => day),
        day => seedPayment(account.id, day, { type: TransactionTypeEnum.INCOME })
    );

    if (isDefined(reconciledInstrumentId)) {
        yield* reconcile(account.id);
    }

    const prepareSpy = vi.spyOn(DatabaseSync.prototype, 'prepare');

    yield* attachMany([...transactionIds, transactionIds[0]], debt.id);

    const statementCount = prepareSpy.mock.calls.length;
    prepareSpy.mockRestore();

    expect(yield* fetchAccountBalance(debt.id)).toBe((100 - paymentCount) * AMOUNT);

    return statementCount;
});

describe('attaching a group of payments to one debt', () => {
    it.effect('adds only an event, a payment and a category write for each further payment', () =>
        Effect.gen(function* () {
            expect((yield* countStatements(30)) - (yield* countStatements(3))).toBe(27 * WRITES_PER_PAYMENT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('adds only the same writes for each further payment from a reconciled account with a known rate', () =>
        Effect.gen(function* () {
            const { baseInstrument: euro } = yield* upsertCurrencyRate(CurrencyEnum.EUR, CurrencyEnum.USD, 1);

            const thirtyPayments = yield* countStatements(30, AccountTypeEnum.CASH, euro.id);
            const threePayments = yield* countStatements(3, AccountTypeEnum.CASH, euro.id);

            expect(thirtyPayments - threePayments).toBe(27 * WRITES_PER_PAYMENT);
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
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW, euro.id);
            const otherDebt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);

            yield* testDb.delete(HistoricalExchangeRateEntityTable);
            yield* insertEuroRates('2026-06-10', [[1, 0.8]]);
            yield* insertEuroRates('2026-06-13', [[1, 0.5]]);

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
            yield* testDb
                .update(TransactionEntityTable)
                .set({ syncZone: HOUSEHOLD_SYNC_ZONE })
                .where(eq(TransactionEntityTable.id, euroExpense));
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* attachMany([euroExpense, income, settled, ownExpense, split, guessedExpense, euroExpense], debt.id);

            const events = yield* fetchEvents(debt.id);
            const entries = yield* testDb.select().from(TransactionEntryEntityTable);
            const transactions = yield* testDb.select().from(TransactionEntityTable);
            const getSyncId = (transactionId: number) => transactions.find(({ id }) => id === transactionId)?.syncId;
            const buildEvent = (transactionId: number, day: number, direction: DebtEventDirectionEnum, amount: number, rate: number) => ({
                transactionId,
                transactionEntryId: entries.find(entry => entry.transactionId === transactionId)?.id,
                source: DebtEventSourceEnum.INCOME_ATTACHMENT,
                direction,
                amount: amount * PRECISION,
                baseInstrumentId: 1,
                baseExchangeRate: rate,
                baseAmount: amount * rate * PRECISION,
                operatedAt: new Date(FIRST_DAY + day * DAY_IN_MS)
            });

            expect(events).toMatchObject([
                buildEvent(euroExpense, 3, DebtEventDirectionEnum.CLOSE, 100, 2),
                buildEvent(income, 1, DebtEventDirectionEnum.OPEN, 800, 1.25),
                buildEvent(ownExpense, 2, DebtEventDirectionEnum.CLOSE, 80, 1.25),
                buildEvent(guessedExpense, 4, DebtEventDirectionEnum.CLOSE, 80, 2)
            ]);
            expect(yield* testDb.select().from(SyncOutboxEntityTable).orderBy(asc(SyncOutboxEntityTable.id))).toMatchObject(
                [
                    { id: euroExpense, syncZone: HOUSEHOLD_SYNC_ZONE, columns: '["transaction_entries","updated_at"]' },
                    { id: income, syncZone: PERSONAL_SYNC_ZONE, columns: '["transaction_entries","updated_at"]' },
                    { id: ownExpense, syncZone: PERSONAL_SYNC_ZONE, columns: '["updated_at"]' },
                    { id: guessedExpense, syncZone: PERSONAL_SYNC_ZONE, columns: '["transaction_entries","updated_at"]' }
                ].flatMap(({ id, syncZone, columns }, index) => [
                    {
                        recordType: 'DebtEvent',
                        syncZone: PERSONAL_SYNC_ZONE,
                        syncId: events[index].syncId,
                        operation: SyncOutboxOperationEnum.SAVE,
                        changedColumns: DEBT_EVENT_COLUMNS
                    },
                    {
                        recordType: 'Transaction',
                        syncZone,
                        syncId: getSyncId(id),
                        operation: SyncOutboxOperationEnum.SAVE,
                        changedColumns: columns
                    }
                ])
            );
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
            expect(yield* fetchAccountBalance(debt.id)).toBe(-540 * PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the debt category of a payment that is not attached to any debt yet', () =>
        Effect.gen(function* () {
            const { id: keptCategoryId } = yield* seed.category('Kept');
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);
            const marked = yield* seedPayment(account.id, 0);
            const unmarked = yield* seedPayment(account.id, 1);

            yield* setCategory(marked, keptCategoryId, CategorySourceEnum.DEBT_SETTLEMENT);
            yield* attachMany([marked, unmarked], debt.id);

            expect((yield* fetchEvents(debt.id)).map(({ transactionId }) => transactionId)).toStrictEqual([marked, unmarked]);
            expect(yield* fetchCategories([marked, unmarked])).toStrictEqual([
                { categoryId: keptCategoryId, categorySource: CategorySourceEnum.DEBT_SETTLEMENT },
                { categoryId: BORROWING_CATEGORY_ID, categorySource: CategorySourceEnum.DEBT_SETTLEMENT }
            ]);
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

            const prepareSpy = vi.spyOn(DatabaseSync.prototype, 'prepare');

            yield* attachMany([guessed, first, last], debt.id);

            const balanceWrites = prepareSpy.mock.calls.filter(([statement]) => statement.startsWith('insert into "account_balances"'));
            prepareSpy.mockRestore();

            expect(balanceWrites).toHaveLength(1);
            expect(yield* fetchCategories([guessed, first, last])).toStrictEqual([
                { categoryId: lastCategoryId, categorySource: CategorySourceEnum.DEBT_SETTLEMENT },
                { categoryId: firstCategoryId, categorySource: CategorySourceEnum.USER },
                { categoryId: lastCategoryId, categorySource: CategorySourceEnum.USER }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('dates the correction of a reconciled debt account from the first payment in the group', () =>
        Effect.gen(function* () {
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT);
            const later = yield* seedPayment(account.id, 5);
            const earlier = yield* seedPayment(account.id, 1);

            yield* reconcile(debt.id);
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
            yield* expectFailureWithoutChanges([payment, nextPayment], debt.id, 'balance rejected');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('checks a deposit after its own payment, before a later payment can fail', () =>
        Effect.gen(function* () {
            const deposit = yield* seed.account({ type: AccountTypeEnum.DEPOSIT });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.LENT);
            const payment = yield* seedPayment(deposit.id, 5);
            const rejectedPayment = yield* seedPayment(deposit.id, 1);

            yield* testDb.$client.unsafe(
                `CREATE TRIGGER reject_later BEFORE INSERT ON debt_events WHEN NEW.transaction_id = ${rejectedPayment} BEGIN SELECT RAISE(ABORT, 'later rejected'); END`
            );
            yield* expectFailureWithoutChanges([rejectedPayment], debt.id, 'later rejected');
            yield* expectFailureWithoutChanges([payment, rejectedPayment], debt.id, 'Deposit balance cannot become negative');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports the missing rate of the first reconciled account before anything a later payment misses', () =>
        Effect.gen(function* () {
            const pound = yield* requireInstrument(CurrencyEnum.GBP);
            const zloty = yield* requireInstrument(CurrencyEnum.PLN);
            const hryvnia = yield* requireInstrument(CurrencyEnum.UAH);
            const poundAccount = yield* seed.account({ instrumentId: pound.id });
            const zlotyAccount = yield* seed.account({ instrumentId: zloty.id });
            const hryvniaAccount = yield* seed.account({ instrumentId: hryvnia.id });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW, pound.id);
            const zlotyPayment = yield* seedPayment(zlotyAccount.id, 5);
            const hryvniaPayment = yield* seedPayment(hryvniaAccount.id, 5);
            const unratedPayment = yield* seedPayment(poundAccount.id, 1);

            yield* testDb.delete(ExchangeRateEntityTable);
            yield* testDb.delete(HistoricalExchangeRateEntityTable);
            yield* insertEuroRates('2026-06-14', [
                [pound.id, 1.25],
                [1, 1.6]
            ]);
            yield* upsertCurrencyRate(CurrencyEnum.PLN, CurrencyEnum.GBP, 1.5);
            yield* upsertCurrencyRate(CurrencyEnum.UAH, CurrencyEnum.GBP, 1.5);
            yield* reconcile(hryvniaAccount.id);
            yield* reconcile(zlotyAccount.id);

            const missingZlotyRate = `Exchange rate ${zloty.id}->1 not found`;

            yield* expectFailureWithoutChanges([zlotyPayment, unratedPayment], debt.id, missingZlotyRate);
            yield* expectFailureWithoutChanges([zlotyPayment, hryvniaPayment], debt.id, missingZlotyRate);
            yield* expectFailureWithoutChanges([unratedPayment, zlotyPayment], debt.id, `Exchange rate ${pound.id}->1 not found`);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('queues each payment right after its event when the payments were saved in the same second', () =>
        Effect.gen(function* () {
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);
            const transactionIds = yield* Effect.forEach([1, 2, 3], day => seedPayment(account.id, day));

            vi.useFakeTimers({ now: FIRST_DAY, toFake: ['Date'] });
            yield* testDb.update(TransactionEntityTable).set({ updatedAt: new Date(FIRST_DAY) });
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* attachMany(transactionIds, debt.id);
            vi.useRealTimers();

            const outbox = yield* testDb.select().from(SyncOutboxEntityTable).orderBy(asc(SyncOutboxEntityTable.id));

            expect(outbox.map(({ recordType }) => recordType)).toStrictEqual(transactionIds.flatMap(() => ['DebtEvent', 'Transaction']));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('corrects each reconciled account right after its first payment, before a later payment can fail', () =>
        Effect.gen(function* () {
            const accounts = [yield* seed.account(), yield* seed.account()];
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);
            const transactionIds = yield* Effect.forEach([0, 1, 2, 3], day => seedPayment(accounts[day % 2].id, day));

            yield* Effect.forEach(accounts, ({ id }) => reconcile(id));
            yield* testDb.$client.unsafe(
                "CREATE TRIGGER reject_correction BEFORE INSERT ON transactions WHEN NEW.type = 'ADJUSTMENT' BEGIN SELECT RAISE(ABORT, 'correction rejected'); END"
            );
            yield* testDb.$client.unsafe(
                `CREATE TRIGGER reject_later BEFORE INSERT ON debt_events WHEN NEW.transaction_id = ${transactionIds[1]} BEGIN SELECT RAISE(ABORT, 'later rejected'); END`
            );
            yield* expectFailureWithoutChanges(transactionIds, debt.id, 'correction rejected');
            yield* testDb.$client.unsafe('DROP TRIGGER reject_correction');
            yield* expectFailureWithoutChanges(transactionIds, debt.id, 'later rejected');
            yield* testDb.$client.unsafe('DROP TRIGGER reject_later');
            yield* testDb.update(TransactionEntityTable).set({ updatedAt: new Date(0) });
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* attachMany(transactionIds, debt.id);

            const queue = yield* testDb
                .select({ recordType: SyncOutboxEntityTable.recordType, type: TransactionEntityTable.type })
                .from(SyncOutboxEntityTable)
                .leftJoin(TransactionEntityTable, eq(TransactionEntityTable.syncId, SyncOutboxEntityTable.syncId))
                .orderBy(asc(SyncOutboxEntityTable.id));

            expect(queue.map(({ recordType, type }) => type ?? recordType)).toStrictEqual([
                'DebtEvent',
                'EXPENSE',
                'ADJUSTMENT',
                'DebtEvent',
                'EXPENSE',
                'ADJUSTMENT',
                'DebtEvent',
                'EXPENSE',
                'DebtEvent',
                'EXPENSE'
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rolls back more than one read batch when the last payment fails and attaches every payment on the next try', () =>
        Effect.gen(function* () {
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);
            const transactionIds = yield* Effect.forEach(
                Array.from({ length: 502 }, (_, index) => index),
                index => seedPayment(account.id, index % 9, { amount: ((index % 9) + 1) * PRECISION })
            );

            yield* testDb.$client.unsafe(
                `CREATE TRIGGER reject_last BEFORE INSERT ON debt_events WHEN NEW.transaction_id = ${Math.max(...transactionIds)} BEGIN SELECT RAISE(ABORT, 'last rejected'); END`
            );
            yield* expectFailureWithoutChanges(transactionIds, debt.id, 'last rejected');
            yield* testDb.$client.unsafe('DROP TRIGGER reject_last');

            const prepareSpy = vi.spyOn(DatabaseSync.prototype, 'prepare');

            yield* attachMany(transactionIds, debt.id);

            const statements = prepareSpy.mock.calls.map(([statement]) => statement);
            prepareSpy.mockRestore();

            const pairedWrites = statements.filter(statement => PAIRED_WRITE.test(statement));

            expect(pairedWrites.map(statement => PAIRED_WRITE.exec(statement)?.[1])).toStrictEqual(
                transactionIds.flatMap(() => ['debt_events', 'transactions', 'transaction_entries'])
            );
            expect(statements.length - pairedWrites.length).toBeLessThanOrEqual(MAX_SHARED_STATEMENTS);

            const entries = yield* testDb
                .select()
                .from(TransactionEntryEntityTable)
                .orderBy(asc(TransactionEntryEntityTable.transactionId));

            expect(yield* fetchEvents(debt.id)).toMatchObject(
                transactionIds.map((transactionId, index) => ({
                    transactionId,
                    transactionEntryId: entries[index].id,
                    direction: DebtEventDirectionEnum.CLOSE,
                    amount: ((index % 9) + 1) * PRECISION,
                    baseInstrumentId: 1,
                    baseExchangeRate: 1,
                    baseAmount: ((index % 9) + 1) * PRECISION,
                    operatedAt: new Date(FIRST_DAY + (index % 9) * DAY_IN_MS)
                }))
            );
            expect(yield* fetchCategories(transactionIds)).toStrictEqual(
                transactionIds.map(() => ({ categoryId: BORROWING_CATEGORY_ID, categorySource: CategorySourceEnum.DEBT_SETTLEMENT }))
            );
            expect(yield* fetchAccountBalance(debt.id)).toBe(-7_497 * PRECISION);
            expect(yield* fetchAccountBalance(account.id)).toBe(-2_503 * PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports a rejected first payment before the missing rate of a later one', () =>
        Effect.gen(function* () {
            const pound = yield* requireInstrument(CurrencyEnum.GBP);
            const account = yield* seed.account({ instrumentId: pound.id });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW, pound.id);
            const ratedPayment = yield* seedPayment(account.id, 5);
            const unratedPayment = yield* seedPayment(account.id, 1);

            yield* testDb.delete(ExchangeRateEntityTable);
            yield* testDb.delete(HistoricalExchangeRateEntityTable);
            yield* insertEuroRates('2026-06-14', [
                [pound.id, 1.25],
                [1, 1.6]
            ]);
            yield* expectFailureWithoutChanges([ratedPayment, unratedPayment], debt.id, `Exchange rate ${pound.id}->1 not found`);
            yield* testDb.$client.unsafe(
                `CREATE TRIGGER reject_first BEFORE INSERT ON debt_events WHEN NEW.transaction_id = ${ratedPayment} BEGIN SELECT RAISE(ABORT, 'first rejected'); END`
            );
            yield* expectFailureWithoutChanges([ratedPayment, unratedPayment], debt.id, 'first rejected');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('fails without changes when a category update is skipped and categorizes every payment on the next try', () =>
        Effect.gen(function* () {
            const account = yield* seed.account();
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW);
            const transactionIds = yield* Effect.forEach([0, 1, 2], day => seedPayment(account.id, day));
            const [, { id: skippedEntryId }] = yield* testDb
                .select({ id: TransactionEntryEntityTable.id })
                .from(TransactionEntryEntityTable)
                .orderBy(asc(TransactionEntryEntityTable.transactionId));

            yield* testDb.$client.unsafe(
                `CREATE TRIGGER skip_entry BEFORE UPDATE OF category_id ON transaction_entries WHEN OLD.id = ${skippedEntryId} BEGIN SELECT RAISE(IGNORE); END`
            );
            yield* expectFailureWithoutChanges(transactionIds, debt.id, `Transaction entry ${skippedEntryId} not found`);
            yield* testDb.$client.unsafe('DROP TRIGGER skip_entry');
            yield* attachMany(transactionIds, debt.id);

            expect(yield* fetchEvents(debt.id)).toHaveLength(3);
            expect(yield* fetchCategories(transactionIds)).toStrictEqual(
                transactionIds.map(() => ({ categoryId: BORROWING_CATEGORY_ID, categorySource: CategorySourceEnum.DEBT_SETTLEMENT }))
            );
            expect(yield* fetchAccountBalance(debt.id)).toBe(-97 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([-1000, 0])('keeps the payment order when accounts were reconciled %d ms from the epoch', reconciledAt =>
        Effect.gen(function* () {
            const pound = yield* requireInstrument(CurrencyEnum.GBP);
            const zloty = yield* requireInstrument(CurrencyEnum.PLN);
            const hryvnia = yield* requireInstrument(CurrencyEnum.UAH);
            const zlotyAccount = yield* seed.account({ instrumentId: zloty.id });
            const hryvniaAccount = yield* seed.account({ instrumentId: hryvnia.id });
            const debt = yield* seedDebtAccount(AccountDebtTypeEnum.BORROW, pound.id);
            const hryvniaPayment = yield* seedPayment(hryvniaAccount.id, 0, { operatedAt: new Date(0) });
            const zlotyPayment = yield* seedPayment(zlotyAccount.id, 0, { operatedAt: new Date(0) });

            yield* testDb.delete(ExchangeRateEntityTable);
            yield* testDb.delete(HistoricalExchangeRateEntityTable);
            yield* insertEuroRates('1970-01-01', [
                [1, 0.8],
                [zloty.id, 1.2],
                [hryvnia.id, 1.2]
            ]);
            yield* upsertCurrencyRate(CurrencyEnum.PLN, CurrencyEnum.GBP, 1.5);
            yield* upsertCurrencyRate(CurrencyEnum.UAH, CurrencyEnum.GBP, 1.5);
            yield* upsertCurrencyRate(CurrencyEnum.GBP, CurrencyEnum.USD, 1.25);
            yield* reconcile(zlotyAccount.id, new Date(reconciledAt));
            yield* reconcile(hryvniaAccount.id, new Date(reconciledAt));

            yield* expectFailureWithoutChanges([hryvniaPayment, zlotyPayment], debt.id, `Exchange rate ${hryvnia.id}->1 not found`);
        }).pipe(Effect.provide(TestLayer))
    );
});
