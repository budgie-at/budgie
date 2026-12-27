import {
    AccountBalanceRepository,
    AccountTypeEnum,
    DEFAULT_TRANSACTION_FILTER,
    LanguageEnum,
    InstrumentTypeEnum,
    convertToMicroUnits,
    PRECISION,
    TransactionDayNetAmountRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionViewRepository
} from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { eq, isNotNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, runRefundScenario, seed, testDb, TestLayer } from '../../harness';

const DAY = new Date(2026, 2, 10, 12, 0, 0);
const NEXT_DAY = new Date(2026, 2, 11, 12, 0, 0);
const DEFAULT_INSTRUMENT_ID = 1;

const getDayNetAmounts = (accountIds: number[] | null, day: Date = DAY) =>
    Effect.flatMap(TransactionDayNetAmountRepository, transactionDayNetAmountRepository =>
        transactionDayNetAmountRepository.getDayNetAmounts(
            accountIds,
            new Date(day.getFullYear(), day.getMonth(), day.getDate()),
            new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999),
            DEFAULT_INSTRUMENT_ID
        )
    );

describe('transaction/day-net-amounts', () => {
    it.effect('totals the whole day even when the page stops inside it', () =>
        Effect.gen(function* () {
            const transactionViewRepository = yield* TransactionViewRepository;
            const account = yield* seed.account({ type: AccountTypeEnum.CASH });

            yield* Effect.forEach([9, 12, 18], (hour, index) =>
                seed.manualExpense({
                    accountId: account.id,
                    amount: (index + 1) * 10 * PRECISION,
                    operatedAt: new Date(2026, 2, 10, hour, 0, 0)
                })
            );

            const page = yield* transactionViewRepository.getAll(
                2,
                { ...DEFAULT_TRANSACTION_FILTER, accountIds: [account.id] },
                LanguageEnum.EN
            );
            expect(page).toHaveLength(2);

            const [day] = yield* getDayNetAmounts([account.id]);
            expect(day).toMatchObject({
                day: '2026-03-10',
                amount: -60 * PRECISION,
                instrumentCount: 1,
                instrumentType: InstrumentTypeEnum.FIAT
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('carries the crypto instrument type for a single-instrument day', () =>
        Effect.gen(function* () {
            const instrument = yield* seed.instrument({ code: 'ETH', name: 'Ethereum', symbol: 'ETH', type: InstrumentTypeEnum.CRYPTO });
            const account = yield* seed.account({ instrumentId: instrument.id });

            yield* seed.manualExpense({ accountId: account.id, amount: convertToMicroUnits(0.001842), operatedAt: DAY });

            const [day] = yield* getDayNetAmounts([account.id]);

            expect(day).toMatchObject({
                instrumentCount: 1,
                instrumentType: InstrumentTypeEnum.CRYPTO,
                instrumentSymbol: 'ETH',
                amount: -convertToMicroUnits(0.001842),
                baseAmount: -convertToMicroUnits(0.001842),
                unvaluedCount: 0
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the security instrument type on a day that mixes cash and a security', () =>
        Effect.gen(function* () {
            const instrument = yield* seed.instrument({
                code: 'YAHOO:BGTX',
                name: 'Budgie Example',
                symbol: 'BGTX',
                type: InstrumentTypeEnum.EQUITY
            });
            const cash = yield* seed.account({ type: AccountTypeEnum.CASH });
            const security = yield* seed.account({ instrumentId: instrument.id });

            yield* seed.manualExpense({ accountId: cash.id, amount: 10 * PRECISION, operatedAt: DAY });
            yield* seed.manualExpense({ accountId: security.id, amount: PRECISION, operatedAt: DAY });

            const [day] = yield* getDayNetAmounts([cash.id, security.id]);

            expect(day).toMatchObject({ instrumentCount: 2, hasSecurity: true });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('flags a security on an unscoped day whatever the row order of crypto, cash and the security', () =>
        Effect.gen(function* () {
            const crypto = yield* seed.instrument({ code: 'ETH', name: 'Ethereum', symbol: 'ETH', type: InstrumentTypeEnum.CRYPTO });
            const equity = yield* seed.instrument({
                code: 'YAHOO:BGTX',
                name: 'Budgie Example',
                symbol: 'BGTX',
                type: InstrumentTypeEnum.EQUITY
            });
            const cryptoAccount = yield* seed.account({ instrumentId: crypto.id });
            const groceries = yield* seed.account({ type: AccountTypeEnum.CASH });
            const security = yield* seed.account({ instrumentId: equity.id });

            yield* seed.manualExpense({ accountId: cryptoAccount.id, amount: convertToMicroUnits(0.001), operatedAt: DAY });
            yield* seed.manualExpense({ accountId: groceries.id, amount: 10 * PRECISION, operatedAt: DAY });
            yield* seed.manualExpense({ accountId: security.id, amount: PRECISION, operatedAt: DAY });

            const [day] = yield* getDayNetAmounts(null);

            expect(day).toMatchObject({ instrumentCount: 3, hasSecurity: true });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('nets a consolidated refund and matches the ledger balance', () =>
        Effect.gen(function* () {
            const accountBalanceRepository = yield* AccountBalanceRepository;
            const { account, result } = yield* runRefundScenario({
                expenseAmount: 120 * PRECISION,
                refundAmounts: [40 * PRECISION],
                expenseOperatedAt: DAY,
                refundDelaySeconds: 3600
            });

            expect(result.consolidated).toBe(1);

            const [day] = yield* getDayNetAmounts([account.id]);
            const ledgerBalances = yield* accountBalanceRepository.getLedgerBalances([account.id]);

            expect(day.amount).toBe(-80 * PRECISION);
            expect(day.amount).toBe(ledgerBalances.get(account.id));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('buckets a later refund on its own day', () =>
        Effect.gen(function* () {
            const { account, result } = yield* runRefundScenario({
                expenseAmount: 120 * PRECISION,
                refundAmounts: [40 * PRECISION],
                expenseOperatedAt: DAY
            });
            expect(result.consolidated).toBe(1);

            const [expenseDay] = yield* getDayNetAmounts([account.id]);
            const [refundDay] = yield* getDayNetAmounts([account.id], NEXT_DAY);

            expect(expenseDay.amount).toBe(-120 * PRECISION);
            expect(refundDay).toMatchObject({ day: '2026-03-11', amount: 40 * PRECISION });
        }).pipe(Effect.provide(TestLayer))
    );

    const seedLaterRefund = runRefundScenario({
        expenseAmount: 120 * PRECISION,
        refundAmounts: [40 * PRECISION],
        expenseOperatedAt: DAY
    });

    const expectNoNextDayTotals = Effect.fnUntraced(function* (accountId: number) {
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        yield* accountBalanceIncrementalService.updateBalancesByAccountIds([accountId]);

        expect(yield* getDayNetAmounts([accountId], NEXT_DAY)).toEqual([]);
    });

    it.effect('skips a deleted refund entry', () =>
        Effect.gen(function* () {
            const { account } = yield* seedLaterRefund;
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ deletedAt: NEXT_DAY })
                .where(isNotNull(TransactionEntryEntityTable.originalTransactionId));

            yield* expectNoNextDayTotals(account.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips a refund whose expense is hidden or deleted', () =>
        Effect.gen(function* () {
            const { account, expense, refunds } = yield* seedLaterRefund;

            for (const change of [{ consolidationParentTransactionId: refunds[0].id }, { deletedAt: NEXT_DAY }]) {
                yield* testDb.update(TransactionEntityTable).set(change).where(eq(TransactionEntityTable.id, expense.id));

                expect(yield* getDayNetAmounts([account.id], NEXT_DAY)).toEqual([]);
            }
            yield* expectNoNextDayTotals(account.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips a deleted refund transaction and keeps a live one out of another account', () =>
        Effect.gen(function* () {
            const { account, refunds } = yield* seedLaterRefund;
            const otherAccount = yield* seed.account({ type: AccountTypeEnum.CASH });

            expect(yield* getDayNetAmounts([otherAccount.id], NEXT_DAY)).toEqual([]);

            yield* testDb.update(TransactionEntityTable).set({ deletedAt: NEXT_DAY }).where(eq(TransactionEntityTable.id, refunds[0].id));

            yield* expectNoNextDayTotals(account.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('counts a transfer into the filtered account as income and cancels it globally', () =>
        Effect.gen(function* () {
            const source = yield* seed.account({ type: AccountTypeEnum.CASH, title: 'Source' });
            const target = yield* seed.account({ type: AccountTypeEnum.CASH, title: 'Target' });

            yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: DAY,
                sourceAccountId: source.id,
                sourceAmount: 50 * PRECISION,
                sourceEntryExchangeRate: 1,
                targetAccountId: target.id,
                targetAmount: 50 * PRECISION,
                toIban: null
            });

            const [targetDay] = yield* getDayNetAmounts([target.id]);
            const [sourceDay] = yield* getDayNetAmounts([source.id]);
            const [globalDay] = yield* getDayNetAmounts(null);

            expect(targetDay.amount).toBe(50 * PRECISION);
            expect(sourceDay.amount).toBe(-50 * PRECISION);
            expect(globalDay.amount).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns no totals for a debt account', () =>
        Effect.gen(function* () {
            const debtAccount = yield* seed.account({ type: AccountTypeEnum.DEBT, title: 'Alice' });

            yield* seed.manualExpense({ accountId: debtAccount.id, amount: 25 * PRECISION, operatedAt: DAY });

            expect(yield* getDayNetAmounts([debtAccount.id])).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reads through date-range, transaction and refund indexes without table or account scans', () =>
        Effect.gen(function* () {
            const repository = yield* TransactionDayNetAmountRepository;
            const explainDayNetAmounts = (accountIds: number[] | null) =>
                explainQueryPlan(getDayNetAmounts(accountIds).pipe(Effect.provideService(TransactionDayNetAmountRepository, repository)));

            for (const plan of [yield* explainDayNetAmounts(null), yield* explainDayNetAmounts([1])]) {
                expect(plan.filter(step => step.startsWith('SCAN'))).toEqual([]);
                expect(plan.filter(step => step.includes('(account_id=?'))).toEqual([]);
                expect(plan).toContain('SEARCH transactions USING INDEX transactions_operated_at_idx (operated_at>? AND operated_at<?)');
                expect(plan).toContain(
                    'SEARCH transaction_entries USING INDEX transaction_entries_original_transaction_idx (original_transaction_id=?)'
                );
            }
        }).pipe(Effect.provide(TestLayer))
    );
});
