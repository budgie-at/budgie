import { it as bunIt } from 'bun:test';

import {
    AccountBalanceRepository,
    AccountEntityTable,
    Db,
    TransactionEntryTypeEnum,
    TRANSFER_PAIR_TIME_WINDOW_SECONDS,
    ExternalSourceEnum,
    InstrumentTypeEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTypeEnum,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import { AccountBalanceIncrementalService, TransactionService, TransferConsolidationService } from '@budgie/ledger';
import { EnableBankingSyncService, OwnTransferRepairService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { ownTransferDetector } from '../../../../../packages/sync/src/core/detector/own-transfer.detector';
import { OwnTransferRepository } from '../../../../../packages/sync/src/core/repository/own-transfer.repository';
import {
    assertStoredBalancesMatchLedger,
    buildEnableBankingToken,
    buildEnableBankingTransaction,
    enableBankingDaysAgo,
    enableBankingStub,
    explainQueryPlan,
    fetchEnableBankingTransactions,
    makeEnableBankingSyncStale,
    refreshAllBalances,
    seed,
    seedEnableBankingAccount,
    seedExchangeRate,
    seedOwnMonobankTransferExpense,
    testDb,
    TestLayer,
    testQueryService
} from '../../harness';
import { walletCaptureSeedHistoricalRate } from '../../harness/wallet-capture/wallet-capture-historical-rate.harness';

const operatedAt = new Date('2026-05-01T12:00:00Z');
const fixture = Effect.gen(function* () {
    const repair = yield* OwnTransferRepairService;
    const { source, target, expense, integration } = yield* seedOwnMonobankTransferExpense(operatedAt);

    return { repair, source, target, expense, integration };
});
const addIncome = (accountId: number) =>
    Effect.gen(function* () {
        const income = yield* seed.bankPairIncome({ operatedAt, externalId: 'incoming' }, { accountId, amount: 50_000_000 });
        yield* seed.updateTransaction(income.id, { externalSource: ExternalSourceEnum.MONOBANK });

        return income;
    });
const findUntrackedAccounts = testDb.query.AccountEntityTable.findMany({ where: { externalId: 'untracked-own-account' } });
const expectUntrackedTransfer = (transactionId: number, accountId: number) =>
    Effect.gen(function* () {
        const untrackedIds = (yield* findUntrackedAccounts).map(untracked => untracked.id);
        const transaction = yield* testQueryService.findTransactionById(transactionId);
        expect(transaction.type).toBe(TransactionTypeEnum.TRANSFER);
        expect(transaction.fromAccountId === accountId ? untrackedIds : [accountId]).toContain(transaction.toAccountId);
        expect(transaction.toAccountId === accountId ? untrackedIds : [accountId]).toContain(transaction.fromAccountId);
    });
const expectExpense = (transactionId: number) =>
    Effect.gen(function* () {
        const transaction = yield* testQueryService.findTransactionById(transactionId);
        expect(transaction.type).toBe(TransactionTypeEnum.EXPENSE);
        expect(transaction.consolidationParentTransactionId).toBeNull();
    });
const expectUnpaired = (expenseId: number, incomeId: number) =>
    Effect.gen(function* () {
        const repair = yield* OwnTransferRepairService;
        expect(yield* repair.repair()).toBe(0);
        yield* expectExpense(expenseId);
        expect((yield* testQueryService.findTransactionById(incomeId)).type).toBe(TransactionTypeEnum.INCOME);
    });
const expectPair = (expenseId: number, incomeId: number, sourceId: number, targetId: number) =>
    Effect.gen(function* () {
        const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
        expect(canonical.type).toBe(TransactionTypeEnum.TRANSFER);
        expect(canonical.fromAccountId).toBe(sourceId);
        expect(canonical.toAccountId).toBe(targetId);
        expect((yield* testQueryService.findTransactionById(expenseId)).consolidationParentTransactionId).toBe(canonical.id);
        expect((yield* testQueryService.findTransactionById(incomeId)).consolidationParentTransactionId).toBe(canonical.id);
    });

const repairAndExpectPair = (scenario: Effect.Success<typeof fixture>, incomeId: number) =>
    Effect.gen(function* () {
        expect(yield* scenario.repair.repair()).toBe(1);
        yield* expectPair(scenario.expense.id, incomeId, scenario.source.id, scenario.target.id);
    });

const repairWithChangeBeforeTransaction = (transactionNumber: number, change: Effect.Effect<unknown, unknown>) =>
    Effect.gen(function* () {
        const repair = yield* OwnTransferRepairService;
        let opened = 0;

        return yield* Effect.provideService(repair.repair(), Db.TransactionBoundary, transaction =>
            Effect.suspend(() => {
                opened += 1;

                return opened === transactionNumber ? Effect.andThen(Effect.orDie(change), transaction) : transaction;
            })
        );
    });
const changeAmount = (transactionId: number) =>
    testDb
        .update(TransactionEntryEntityTable)
        .set({ amount: 80_000_000 })
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId))
        .pipe(Effect.andThen(refreshAllBalances(testDb)));
const addCompetingIncome = () =>
    Effect.gen(function* () {
        const [untracked] = yield* findUntrackedAccounts;
        const account = yield* seed.account({ title: 'New account', externalId: 'new-account' });
        yield* seed.directTransfer({
            exchangeRate: 1,
            operatedAt: new Date(operatedAt.getTime() + 2 * 86_400_000),
            sourceAccountId: untracked.id,
            sourceAmount: 50_000_000,
            sourceEntryExchangeRate: 1,
            targetAccountId: account.id,
            targetAmount: 50_000_000,
            toIban: null
        });
        yield* refreshAllBalances(testDb);
    });

describe('account/own-transfer-repair', () => {
    it.effect('does not merge a payment whose amount changed after it was matched', () =>
        Effect.gen(function* () {
            const { source, target, expense } = yield* fixture;
            const income = yield* addIncome(target.id);
            const balances = yield* AccountBalanceRepository;
            expect(yield* repairWithChangeBeforeTransaction(1, changeAmount(income.id))).toBe(0);
            yield* expectUnpaired(expense.id, income.id);
            expect([...(yield* balances.getLedgerBalances([source.id, target.id])).values()]).toEqual([-50_000_000, 80_000_000]);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges an unchanged pair although something else was written after the match', () =>
        Effect.gen(function* () {
            const { source, target, expense } = yield* fixture;
            const income = yield* addIncome(target.id);
            expect(yield* repairWithChangeBeforeTransaction(1, seed.account())).toBe(1);
            yield* expectPair(expense.id, income.id, source.id, target.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'whose amount changed', buildChange: changeAmount },
        { name: 'with a competing payment on a new account', buildChange: addCompetingIncome }
    ])('does not merge an untracked transfer $name before the untracked transfers are paired', ({ buildChange }) =>
        Effect.gen(function* () {
            const [sender, receiver] = [yield* seed.account(), yield* seed.account()];
            const expense = yield* seed.bankPairExpense(
                { operatedAt, externalId: 'out-leg' },
                { accountId: sender.id, amount: 50_000_000 }
            );
            const income = yield* seed.bankPairIncome(
                { operatedAt: new Date(operatedAt.getTime() + 3 * 86_400_000), externalId: 'in-leg' },
                { accountId: receiver.id, amount: 50_000_000 }
            );
            for (const { id } of [expense, income]) {
                yield* seed.updateTransaction(id, { title: 'Eigenes Konto', externalSource: ExternalSourceEnum.ENABLE_BANKING });
            }
            expect(yield* repairWithChangeBeforeTransaction(2, buildChange(income.id))).toBe(2);
            yield* expectUntrackedTransfer(expense.id, sender.id);
            yield* expectUntrackedTransfer(income.id, receiver.id);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs an API-id account using the mask in its title', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            const income = yield* addIncome(target.id);
            const repository = yield* OwnTransferRepository;
            expect(yield* repository.findOpposites([expense.id])).toEqual([
                { transactionId: expense.id, oppositeId: income.id, isRejected: 0 }
            ]);
            expect((yield* explainQueryPlan(repository.findOpposites([expense.id]))).some(step => step.includes('SEARCH'))).toBe(true);
            expect(yield* repair.repair()).toBe(1);
            yield* expectPair(expense.id, income.id, source.id, target.id);
            expect(yield* repair.repair()).toBe(0);
        }).pipe(Effect.provide([OwnTransferRepository.layer, TestLayer]))
    );

    it.effect('does not pair a fee amount with an income', () =>
        Effect.gen(function* () {
            const { source, target, expense } = yield* fixture;
            yield* seed.feeEntry(expense.id, 'fee', { accountId: source.id, amount: 500_000 });
            const income = yield* seed.bankPairIncome(
                { operatedAt, externalId: 'small-income' },
                { accountId: target.id, amount: 500_000 }
            );
            yield* seed.updateTransaction(income.id, { externalSource: ExternalSourceEnum.MONOBANK });
            yield* expectUnpaired(expense.id, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs the principal and preserves the fee and ledger balances', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            yield* seed.feeEntry(expense.id, 'fee', { accountId: source.id, amount: 500_000 });
            const income = yield* addIncome(target.id);
            const balances = yield* AccountBalanceRepository;
            const before = yield* balances.getLedgerBalances([source.id, target.id]);
            expect(yield* repair.repair()).toBe(1);
            yield* expectPair(expense.id, income.id, source.id, target.id);
            expect(yield* balances.getLedgerBalances([source.id, target.id])).toEqual(before);
            const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            expect(
                (yield* testQueryService.fetchEntriesByTransactionId(canonical.id))
                    .filter(entry => entry.type === TransactionEntryTypeEnum.FEE && !isDefined(entry.originalTransactionId))
                    .map(entry => entry.amount)
            ).toEqual([500_000]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects an opposite on a different account from the explicit card', () =>
        Effect.gen(function* () {
            const { expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: '*2468' });
            const other = yield* seed.account();
            const income = yield* addIncome(other.id);
            yield* expectUnpaired(expense.id, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects an opposite whose card mask identifies a third account', () =>
        Effect.gen(function* () {
            const { target, expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'На свою картку' });
            yield* seed.account({ title: 'Third •1357' });
            const income = yield* addIncome(target.id);
            yield* seed.updateTransaction(income.id, { title: 'З картки *1357' });
            yield* expectUnpaired(expense.id, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs a phrase when the opposite card mask identifies the source', () =>
        Effect.gen(function* () {
            const scenario = yield* fixture;
            yield* seed.updateTransaction(scenario.expense.id, { title: 'На свою картку' });
            yield* testDb.update(AccountEntityTable).set({ title: 'Source •9753' }).where(eq(AccountEntityTable.id, scenario.source.id));
            const income = yield* addIncome(scenario.target.id);
            yield* seed.updateTransaction(income.id, { title: 'З картки *9753' });
            yield* repairAndExpectPair(scenario, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not convert into a released external account without an opposite', () =>
        Effect.gen(function* () {
            const scenario = yield* fixture;
            yield* testDb
                .update(AccountEntityTable)
                .set({ integrationId: null, externalSource: ExternalSourceEnum.PRIVATBANK })
                .where(eq(AccountEntityTable.id, scenario.target.id));
            expect(yield* scenario.repair.repair()).toBe(0);
            yield* expectExpense(scenario.expense.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('uses the unique opposite to disambiguate two matching cards', () =>
        Effect.gen(function* () {
            const scenario = yield* fixture;
            yield* seed.account({ title: 'Another card •2468' });
            const income = yield* addIncome(scenario.target.id);
            yield* repairAndExpectPair(scenario, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs an income-side own-card candidate in the correct direction', () =>
        Effect.gen(function* () {
            const scenario = yield* fixture;
            yield* seed.updateTransaction(scenario.expense.id, { title: 'Bank payment' });
            yield* testDb.update(AccountEntityTable).set({ title: 'Source •2468' }).where(eq(AccountEntityTable.id, scenario.source.id));
            const income = yield* addIncome(scenario.target.id);
            yield* seed.updateTransaction(income.id, { title: 'Зі своєї картки *2468' });
            yield* repairAndExpectPair(scenario, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('re-pairs an abbreviated identity fallback once a unique opposite arrives', () =>
        Effect.gen(function* () {
            const scenario = yield* fixture;
            yield* seed.updateTransaction(scenario.expense.id, { title: 'Олена К.' });
            expect(yield* scenario.repair.repair()).toBe(1);
            yield* expectUntrackedTransfer(scenario.expense.id, scenario.source.id);
            const income = yield* addIncome(scenario.target.id);
            yield* repairAndExpectPair(scenario, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts a manual card target despite an unrelated foreign-currency income', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            yield* testDb
                .update(AccountEntityTable)
                .set({ integrationId: null, externalSource: null })
                .where(eq(AccountEntityTable.id, target.id));
            const instrument = yield* seed.instrument({ code: 'USD' });
            const unrelated = yield* seed.account({ instrumentId: instrument.id });
            const income = yield* addIncome(unrelated.id);
            yield* seed.updateTransaction(income.id, { title: 'Salary' });
            expect(yield* repair.repair()).toBe(1);
            const transaction = yield* testQueryService.findTransactionById(expense.id);
            expect(transaction.type).toBe(TransactionTypeEnum.TRANSFER);
            expect(transaction.fromAccountId).toBe(source.id);
            expect(transaction.toAccountId).toBe(target.id);
            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.INCOME);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not convert a manual target in another instrument', () =>
        Effect.gen(function* () {
            const { repair, target, expense } = yield* fixture;
            const instrument = yield* seed.instrument({ code: 'USD' });
            yield* testDb
                .update(AccountEntityTable)
                .set({ integrationId: null, instrumentId: instrument.id })
                .where(eq(AccountEntityTable.id, target.id));
            expect(yield* repair.repair()).toBe(0);
            yield* expectExpense(expense.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves a synced card without its opposite unchanged and creates no account', () =>
        Effect.gen(function* () {
            const { repair, expense } = yield* fixture;
            expect(yield* repair.repair()).toBe(0);
            yield* expectExpense(expense.id);
            expect(yield* findUntrackedAccounts).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs two Monobank cards when their legs arrive in separate scoped repairs', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense, integration } = yield* fixture;
            const balances = yield* AccountBalanceRepository;
            yield* testDb
                .update(AccountEntityTable)
                .set({ integrationId: integration.id, externalSource: ExternalSourceEnum.MONOBANK, externalId: 'source-mono-id' })
                .where(eq(AccountEntityTable.id, source.id));
            yield* testDb
                .update(AccountEntityTable)
                .set({ externalSource: ExternalSourceEnum.MONOBANK })
                .where(eq(AccountEntityTable.id, target.id));
            yield* seed.updateTransaction(expense.id, { title: 'На свою картку' });
            expect(yield* repair.repair({ operatedAtFrom: operatedAt, operatedAtTo: operatedAt, transactionIds: [expense.id] })).toBe(1);
            yield* expectUntrackedTransfer(expense.id, source.id);
            const [untracked] = yield* findUntrackedAccounts;
            expect((yield* balances.getByAccountIds([untracked.id])).map(balance => balance.amount)).toEqual([50_000_000]);
            const income = yield* addIncome(target.id);
            expect(yield* repair.repair({ operatedAtFrom: operatedAt, operatedAtTo: operatedAt, transactionIds: [income.id] })).toBe(1);
            yield* expectPair(expense.id, income.id, source.id, target.id);
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toHaveLength(1);
            expect(
                yield* testDb.query.TransactionEntryEntityTable.findMany({
                    where: { accountId: untracked.id, originalTransactionId: { isNull: true }, deletedAt: { isNull: true } }
                })
            ).toEqual([]);
            expect(
                yield* testDb.query.TransactionEntityTable.findMany({
                    where: {
                        OR: [{ fromAccountId: untracked.id }, { toAccountId: untracked.id }],
                        consolidationParentTransactionId: { isNull: true },
                        deletedAt: { isNull: true }
                    }
                })
            ).toEqual([]);
            expect((yield* balances.getByAccountIds([untracked.id])).map(balance => balance.amount)).toEqual([0]);
            expect((yield* balances.getLedgerBalances([untracked.id])).get(untracked.id) ?? 0).toBe(0);
            expect(yield* repair.repair()).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(['untracked', 'fresh'])('does not re-pair with a competing %s movement outside the scope', competitorKind =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            const firstDate = new Date(operatedAt.getTime() - TRANSFER_PAIR_TIME_WINDOW_SECONDS * 1000);
            const competitorDate = new Date(operatedAt.getTime() + TRANSFER_PAIR_TIME_WINDOW_SECONDS * 1000);
            yield* seed.updateTransaction(expense.id, { title: 'На свою картку' });
            yield* testDb.update(TransactionEntityTable).set({ operatedAt: firstDate }).where(eq(TransactionEntityTable.id, expense.id));
            expect(yield* repair.repair()).toBe(1);
            const competitor = yield* seed.bankPairExpense(
                { operatedAt: competitorDate, externalId: 'competitor' },
                { accountId: source.id, amount: 50_000_000 }
            );
            yield* seed.updateTransaction(competitor.id, { title: 'На свою картку', externalSource: ExternalSourceEnum.MONOBANK });
            if (competitorKind === 'untracked') {
                expect(yield* repair.repair()).toBe(1);
            }
            const income = yield* addIncome(target.id);
            const balances = yield* AccountBalanceIncrementalService;
            yield* balances.updateBalancesByAccountIds([source.id, target.id]);
            expect(yield* repair.repair({ operatedAtFrom: firstDate, operatedAtTo: firstDate, transactionIds: [expense.id] })).toBe(0);
            yield* expectUntrackedTransfer(expense.id, source.id);
            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.INCOME);
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toEqual([]);
            if (competitorKind === 'untracked') {
                yield* expectUntrackedTransfer(competitor.id, source.id);
            } else {
                yield* expectExpense(competitor.id);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { title: 'fee-deducted', currency: 'UAH', received: 9_900_000, sent: 10_000_000, rate: null, paired: true },
        { title: 'in-band foreign-currency', currency: 'USD', received: 9_900_000, sent: 250_000, rate: 40, paired: true },
        { title: 'out-of-band foreign-currency', currency: 'USD', received: 9_900_000, sent: 2_500_000, rate: 40, paired: false },
        {
            title: 'unrated foreign-currency',
            currency: 'USD',
            received: 9_900_000,
            sent: 250_000,
            rate: null,
            paired: false,
            withdrawal: true
        }
    ])('re-pairs a late $title expense with a Binance deposit: $paired', ({ currency, received, sent, rate, paired, withdrawal }) =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const balances = yield* AccountBalanceRepository;
            const binance = yield* seed.account();
            const deposit = yield* seed.bankPairIncome({ operatedAt, externalId: 'deposit' }, { accountId: binance.id, amount: received });
            yield* seed.updateTransaction(deposit.id, { title: 'Binance UAH deposit', externalSource: ExternalSourceEnum.BINANCE });
            expect(yield* repair.repair()).toBe(1);
            const [untracked] = yield* findUntrackedAccounts;
            const instrument = yield* seed.instrument({ code: currency });
            if (isDefined(rate)) {
                yield* walletCaptureSeedHistoricalRate(instrument.id, binance.instrumentId, rate, '2026-04-30');
            }
            const bank = yield* seed.account({ instrumentId: currency === 'UAH' ? binance.instrumentId : instrument.id });
            const expense = yield* seed.bankPairExpense({ operatedAt, externalId: 'late-expense' }, { accountId: bank.id, amount: sent });
            yield* seed.updateTransaction(expense.id, {
                title: withdrawal === true ? 'Binance USD withdrawal' : 'На свою картку',
                externalSource: withdrawal === true ? ExternalSourceEnum.BINANCE : ExternalSourceEnum.MONOBANK
            });
            const before = yield* balances.getLedgerBalances([binance.id, bank.id]);
            if (!paired) {
                yield* repair.repair();
                expect((yield* testQueryService.findTransactionById(expense.id)).consolidationParentTransactionId).toBeNull();
                yield* expectUntrackedTransfer(deposit.id, binance.id);
                expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toEqual([]);
                expect(yield* balances.getLedgerBalances([binance.id, bank.id])).toEqual(before);

                return;
            }
            expect(yield* repair.repair()).toBe(1);
            yield* expectPair(expense.id, deposit.id, bank.id, binance.id);
            const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            const entries = (yield* testQueryService.fetchEntriesByTransactionId(canonical.id)).filter(
                entry => !isDefined(entry.originalTransactionId)
            );
            expect(entries.find(entry => entry.accountId === bank.id && entry.type === TransactionEntryTypeEnum.CREDIT)?.amount).toBe(sent);
            expect(entries.find(entry => entry.accountId === binance.id && entry.type === TransactionEntryTypeEnum.DEBIT)?.amount).toBe(
                received
            );
            expect(canonical.exchangeRate).toBe(sent / received);
            expect(yield* balances.getLedgerBalances([binance.id, bank.id])).toEqual(before);
            expect((yield* balances.getByAccountIds([untracked.id])).map(balance => balance.amount)).toEqual([0]);
            expect((yield* balances.getLedgerBalances([untracked.id])).get(untracked.id) ?? 0).toBe(0);
            expect(yield* findUntrackedAccounts).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('restores reserved account flags even with no scoped candidates', () =>
        Effect.gen(function* () {
            const { repair, expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'На свою картку' });
            expect(yield* repair.repair()).toBe(1);
            const [untracked] = yield* findUntrackedAccounts;
            yield* testDb
                .update(AccountEntityTable)
                .set({ isActive: true, includeInNetWorth: true })
                .where(eq(AccountEntityTable.id, untracked.id));
            const emptyDate = new Date(operatedAt.getTime() + 86_400_000);
            expect(yield* repair.repair({ operatedAtFrom: emptyDate, operatedAtTo: emptyDate, transactionIds: [] })).toBe(0);
            expect(yield* findUntrackedAccounts).toEqual([
                expect.objectContaining({ id: untracked.id, isActive: false, includeInNetWorth: false })
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores an unrelated purchase when converting an own deposit', () =>
        Effect.gen(function* () {
            const { repair, expense, target } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'Groceries' });
            const deposit = yield* seed.bankPairIncome({ operatedAt, externalId: 'deposit' }, { accountId: target.id, amount: 9_900_000 });
            yield* seed.updateTransaction(deposit.id, { title: 'Binance UAH deposit', externalSource: ExternalSourceEnum.BINANCE });
            expect(yield* repair.repair()).toBe(1);
            yield* expectUntrackedTransfer(deposit.id, target.id);
            yield* expectExpense(expense.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('preserves a phrase with two matching card targets', () =>
        Effect.gen(function* () {
            const { repair, expense } = yield* fixture;
            yield* seed.account({ title: 'Another card •2468' });
            expect(yield* repair.repair()).toBe(0);
            yield* expectExpense(expense.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('preserves two expenses competing for one eligible income', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            const duplicate = yield* seed.bankPairExpense(
                { operatedAt, externalId: 'duplicate' },
                { accountId: source.id, amount: 50_000_000 }
            );
            yield* seed.updateTransaction(duplicate.id, { title: 'На свою картку', externalSource: ExternalSourceEnum.MONOBANK });
            const income = yield* addIncome(target.id);
            expect(yield* repair.repair()).toBe(0);
            yield* expectExpense(expense.id);
            yield* expectExpense(duplicate.id);
            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.INCOME);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not convert into a manual account with an existing manual opposite', () =>
        Effect.gen(function* () {
            const { target, expense } = yield* fixture;
            yield* testDb.update(AccountEntityTable).set({ integrationId: null }).where(eq(AccountEntityTable.id, target.id));
            const income = yield* addIncome(target.id);
            yield* testDb.update(TransactionEntityTable).set({ externalSource: null }).where(eq(TransactionEntityTable.id, income.id));
            yield* expectUnpaired(expense.id, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('preserves a user-edited opposite', () =>
        Effect.gen(function* () {
            const { target, expense } = yield* fixture;
            const income = yield* addIncome(target.id);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ updatedBy: TransactionUpdatedByEnum.USER })
                .where(eq(TransactionEntityTable.id, income.id));
            yield* expectUnpaired(expense.id, income.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts a unique manual card without an opposite exactly once', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            yield* testDb.update(AccountEntityTable).set({ integrationId: null }).where(eq(AccountEntityTable.id, target.id));
            expect(yield* repair.repair()).toBe(1);
            const result = yield* testQueryService.findTransactionById(expense.id);
            expect(result.type).toBe(TransactionTypeEnum.TRANSFER);
            expect(result.fromAccountId).toBe(source.id);
            expect(result.toAccountId).toBe(target.id);
            expect(yield* repair.repair()).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { converts: false, externalId: '1234', targetTitle: 'Savings', title: 'Переказ на картку *1234' },
        { converts: true, externalId: '537541******1234', targetTitle: 'Savings', title: 'Переказ на картку *1234' },
        { converts: false, externalId: 'fixture-mono-id', targetTitle: 'Monobank Black •1234', title: 'SQ *1234 COFFEE' },
        { converts: true, externalId: 'fixture-mono-id', targetTitle: 'Monobank Black •1234', title: 'Переказ на картку *1234' }
    ])('manual target $externalId / $targetTitle with "$title" converts: $converts', ({ converts, externalId, targetTitle, title }) =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            yield* testDb
                .update(AccountEntityTable)
                .set({ integrationId: null, externalId, title: targetTitle })
                .where(eq(AccountEntityTable.id, target.id));
            yield* seed.updateTransaction(expense.id, { title });
            expect(yield* repair.repair()).toBe(converts ? 1 : 0);
            if (converts) {
                const result = yield* testQueryService.findTransactionById(expense.id);
                expect(result.type).toBe(TransactionTypeEnum.TRANSFER);
                expect(result.fromAccountId).toBe(source.id);
                expect(result.toAccountId).toBe(target.id);
            } else {
                yield* expectExpense(expense.id);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('uses Binance titles only for pairing', () =>
        Effect.gen(function* () {
            const { repair, source, target, expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'Binance USDT withdrawal', externalSource: ExternalSourceEnum.BINANCE });
            expect(yield* repair.repair()).toBe(0);
            yield* expectExpense(expense.id);
            const income = yield* addIncome(target.id);
            expect(yield* repair.repair()).toBe(1);
            yield* expectPair(expense.id, income.id, source.id, target.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts an unmatched own movement to the untracked account exactly once', () =>
        Effect.gen(function* () {
            const { repair, source, expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'Олена Коваленко' });
            expect(yield* repair.repair()).toBe(1);
            yield* expectUntrackedTransfer(expense.id, source.id);
            expect(yield* repair.repair()).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a second real income next to a pair whose income was an untracked transfer first', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const consolidation = yield* TransferConsolidationService;
            const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
            yield* seed.bankIntegration({ provider: ExternalSourceEnum.MONOBANK, label: 'Коваленко Олена' });
            const source = yield* seed.account();
            const target = yield* seed.account();
            const side = (accountId: number) => ({ accountId, amount: 50_000_000, mccCategoryId });
            const first = yield* seed.bankPairIncome({ operatedAt, externalId: 'first' }, side(target.id));
            yield* seed.updateTransaction(first.id, { title: 'Коваленко Олена', externalSource: ExternalSourceEnum.MONOBANK });
            expect(yield* repair.repair()).toBe(1);
            yield* expectUntrackedTransfer(first.id, target.id);
            const expense = yield* seed.bankPairExpense({ operatedAt, externalId: 'outgoing' }, side(source.id));
            yield* seed.updateTransaction(expense.id, { title: 'Коваленко Олена', externalSource: ExternalSourceEnum.MONOBANK });
            expect(yield* repair.repair()).toBe(1);
            yield* expectPair(expense.id, first.id, source.id, target.id);

            const second = yield* seed.bankPairIncome(
                { operatedAt: new Date(operatedAt.getTime() + 60_000), externalId: 'second' },
                side(target.id)
            );
            yield* seed.updateTransaction(second.id, { externalSource: ExternalSourceEnum.MONOBANK });
            yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);
            yield* consolidation.consolidate(null);

            expect((yield* testQueryService.findTransactionById(second.id)).consolidationParentTransactionId).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a separated untracked transfer and its income apart', () =>
        Effect.gen(function* () {
            const { repair, target, expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'Коваленко Олена', externalSource: ExternalSourceEnum.ENABLE_BANKING });
            expect(yield* repair.repair()).toBe(1);
            const income = yield* seed.bankPairIncome(
                { operatedAt: new Date(operatedAt.getTime() + 60_000), externalId: 'separated-income' },
                { accountId: target.id, amount: 50_000_000 }
            );
            yield* seed.updateTransaction(income.id, { title: 'Коваленко Олена', externalSource: ExternalSourceEnum.MONOBANK });
            expect(yield* repair.repair()).toBe(1);
            const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            yield* (yield* TransactionService).revertConsolidationByUser(canonical.id);
            expect(yield* repair.repair()).toBe(0);
            const separatedIncome = yield* testQueryService.findTransactionById(income.id);
            expect(separatedIncome.type).toBe(TransactionTypeEnum.INCOME);
            expect(separatedIncome.consolidationParentTransactionId).toBeNull();
            expect((yield* testQueryService.findTransactionById(expense.id)).consolidationParentTransactionId).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts only a Binance fiat deposit without a counterpart', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const fiat = yield* seed.account();
            const bitcoin = yield* seed.instrument({ code: 'BTC', name: 'Bitcoin', symbol: 'BTC', type: InstrumentTypeEnum.CRYPTO });
            const crypto = yield* seed.account({ instrumentId: bitcoin.id });
            const cryptoOperatedAt = new Date(operatedAt.getTime() + 86_400_000);
            const seedMovement = (accountId: number, type: TransactionTypeEnum, title: string, amount: number) =>
                Effect.gen(function* () {
                    const movementOperatedAt = accountId === crypto.id ? cryptoOperatedAt : operatedAt;
                    const transaction =
                        type === TransactionTypeEnum.INCOME
                            ? yield* seed.bankPairIncome({ operatedAt: movementOperatedAt, externalId: title }, { accountId, amount })
                            : yield* seed.bankPairExpense({ operatedAt: movementOperatedAt, externalId: title }, { accountId, amount });
                    yield* seed.updateTransaction(transaction.id, { title, externalSource: ExternalSourceEnum.BINANCE });

                    return transaction;
                });
            const fiatDeposit = yield* seedMovement(fiat.id, TransactionTypeEnum.INCOME, 'Binance UAH deposit', 10_000_000);
            const fiatWithdrawal = yield* seedMovement(fiat.id, TransactionTypeEnum.EXPENSE, 'Binance UAH withdrawal', 20_000_000);
            const cryptoDeposit = yield* seedMovement(crypto.id, TransactionTypeEnum.INCOME, 'Binance BTC deposit', 30_000_000);
            const cryptoWithdrawal = yield* seedMovement(crypto.id, TransactionTypeEnum.EXPENSE, 'Binance BTC withdrawal', 40_000_000);
            expect(yield* repair.repair()).toBe(1);
            yield* expectUntrackedTransfer(fiatDeposit.id, fiat.id);
            yield* expectExpense(fiatWithdrawal.id);
            yield* expectExpense(cryptoWithdrawal.id);
            expect((yield* testQueryService.findTransactionById(cryptoDeposit.id)).type).toBe(TransactionTypeEnum.INCOME);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not convert a fee-deducted Binance fiat deposit with a bank expense in the window', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const binance = yield* seed.account();
            const bank = yield* seed.account();
            const deposit = yield* seed.bankPairIncome(
                { operatedAt, externalId: 'binance-deposit' },
                { accountId: binance.id, amount: 9_900_000 }
            );
            yield* seed.updateTransaction(deposit.id, { title: 'Binance UAH deposit', externalSource: ExternalSourceEnum.BINANCE });
            const expense = yield* seed.bankPairExpense(
                { operatedAt, externalId: 'bank-expense' },
                { accountId: bank.id, amount: 10_000_000 }
            );
            yield* seed.updateTransaction(expense.id, { title: 'Binance', externalSource: ExternalSourceEnum.MONOBANK });
            expect(yield* repair.repair()).toBe(0);
            expect((yield* testQueryService.findTransactionById(deposit.id)).type).toBe(TransactionTypeEnum.INCOME);
            yield* expectExpense(expense.id);
            expect(yield* findUntrackedAccounts).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not convert an own movement with an opposite leg in another instrument', () =>
        Effect.gen(function* () {
            const { expense } = yield* fixture;
            yield* seed.updateTransaction(expense.id, { title: 'Олена Коваленко' });
            const dollar = yield* seed.instrument({ code: 'USD' });
            const dollarAccount = yield* seed.account({ instrumentId: dollar.id });
            const income = yield* seed.bankPairIncome(
                { operatedAt, externalId: 'dollar-income' },
                { accountId: dollarAccount.id, amount: 1_200_000 }
            );
            yield* seed.updateTransaction(income.id, { title: 'На свою картку', externalSource: ExternalSourceEnum.MONOBANK });
            yield* expectUnpaired(expense.id, income.id);
            expect(yield* findUntrackedAccounts).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { title: 'Enable Banking legs 3 days apart', source: ExternalSourceEnum.ENABLE_BANKING, days: 3, merged: true },
        { title: 'Enable Banking legs 8 days apart', source: ExternalSourceEnum.ENABLE_BANKING, days: 8, merged: false },
        { title: 'Monobank legs 3 days apart', source: ExternalSourceEnum.MONOBANK, days: 3, merged: false },
        { title: 'different amounts', source: ExternalSourceEnum.ENABLE_BANKING, days: 3, merged: false, received: 49_000_000 },
        { title: 'different instruments', source: ExternalSourceEnum.ENABLE_BANKING, days: 3, merged: false, currency: 'USD' },
        { title: 'the same account', source: ExternalSourceEnum.ENABLE_BANKING, days: 3, merged: false, sameAccount: true },
        { title: 'a competing counterpart', source: ExternalSourceEnum.ENABLE_BANKING, days: 3, merged: false, competitor: true }
    ])('untracked own transfers with $title merged: $merged', ({ source, days, merged, received, currency, sameAccount, competitor }) =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const balances = yield* AccountBalanceRepository;
            const sender = yield* seed.account();
            const instrument = isDefined(currency) ? yield* seed.instrument({ code: currency }) : null;
            if (isDefined(instrument)) {
                yield* seedExchangeRate(instrument.id, sender.instrumentId, 40);
            }
            const receiver =
                sameAccount === true ? sender : yield* seed.account({ ...(isDefined(instrument) && { instrumentId: instrument.id }) });
            const seedLeg = (type: TransactionTypeEnum, accountId: number, offsetDays: number, amount: number) =>
                Effect.gen(function* () {
                    const legInput = {
                        operatedAt: new Date(operatedAt.getTime() + offsetDays * 86_400_000),
                        externalId: `${type}-${offsetDays}`
                    };
                    const leg =
                        type === TransactionTypeEnum.INCOME
                            ? yield* seed.bankPairIncome(legInput, { accountId, amount })
                            : yield* seed.bankPairExpense(legInput, { accountId, amount });
                    yield* seed.updateTransaction(leg.id, { title: 'Eigenes Konto', externalSource: source });

                    return leg;
                });
            const expense = yield* seedLeg(TransactionTypeEnum.EXPENSE, sender.id, 0, 50_000_000);
            const income = yield* seedLeg(TransactionTypeEnum.INCOME, receiver.id, days, received ?? 50_000_000);
            if (competitor === true) {
                yield* seedLeg(TransactionTypeEnum.EXPENSE, sender.id, 1, 50_000_000);
            }
            const before = yield* balances.getLedgerBalances([sender.id, receiver.id]);
            yield* repair.repair();
            expect(yield* repair.repair()).toBe(0);
            expect(yield* balances.getLedgerBalances([sender.id, receiver.id])).toEqual(before);
            if (merged) {
                yield* expectPair(expense.id, income.id, sender.id, receiver.id);
                const [untracked] = yield* findUntrackedAccounts;
                expect((yield* balances.getByAccountIds([untracked.id])).map(balance => balance.amount)).toEqual([0]);
            } else {
                yield* expectUntrackedTransfer(expense.id, sender.id);
                yield* expectUntrackedTransfer(income.id, receiver.id);
                expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toEqual([]);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges untracked legs held on two untracked accounts of one instrument and refreshes both', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const balances = yield* AccountBalanceRepository;
            const sender = yield* seed.account();
            const receiver = yield* seed.account();
            const incomeAt = new Date(operatedAt.getTime() + 3 * 86_400_000);
            const expense = yield* seed.bankPairExpense(
                { operatedAt, externalId: 'out-leg' },
                { accountId: sender.id, amount: 50_000_000 }
            );
            yield* seed.updateTransaction(expense.id, { title: 'Eigenes Konto', externalSource: ExternalSourceEnum.ENABLE_BANKING });
            expect(yield* repair.repair({ operatedAtFrom: operatedAt, operatedAtTo: operatedAt, transactionIds: [expense.id] })).toBe(1);
            const [first] = yield* findUntrackedAccounts;
            const second = yield* seed.account({
                externalId: first.externalId ?? '',
                instrumentId: first.instrumentId,
                isActive: false,
                includeInNetWorth: false
            });
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ accountId: second.id })
                .where(and(eq(TransactionEntryEntityTable.transactionId, expense.id), eq(TransactionEntryEntityTable.accountId, first.id)));
            yield* testDb.update(TransactionEntityTable).set({ toAccountId: second.id }).where(eq(TransactionEntityTable.id, expense.id));
            yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([first.id, second.id]);
            const income = yield* seed.bankPairIncome(
                { operatedAt: incomeAt, externalId: 'in-leg' },
                { accountId: receiver.id, amount: 50_000_000 }
            );
            yield* seed.updateTransaction(income.id, { title: 'Eigenes Konto', externalSource: ExternalSourceEnum.ENABLE_BANKING });
            yield* repair.repair({ operatedAtFrom: incomeAt, operatedAtTo: incomeAt, transactionIds: [income.id] });
            yield* expectPair(expense.id, income.id, sender.id, receiver.id);
            expect((yield* balances.getByAccountIds([first.id, second.id])).map(balance => balance.amount)).toEqual([0, 0]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges untracked Enable Banking legs from a scoped repair and keeps them merged after a re-sync', () =>
        Effect.gen(function* () {
            const repair = yield* OwnTransferRepairService;
            const service = yield* EnableBankingSyncService;
            const token = buildEnableBankingToken('session-own');
            const sender = yield* seedEnableBankingAccount({ hash: 'hash-sender', token });
            const receiver = yield* seedEnableBankingAccount({ hash: 'hash-receiver', token });
            enableBankingStub.session('session-own', [
                { uid: 'uid-sender', hash: 'hash-sender' },
                { uid: 'uid-receiver', hash: 'hash-receiver' }
            ]);
            const stubLeg = (uid: string, indicator: string, daysAgo: number) => {
                enableBankingStub.balances(uid);
                enableBankingStub.transactions(uid, () => ({
                    transactions: [
                        buildEnableBankingTransaction({
                            entry_reference: `${uid}-own`,
                            transaction_amount: { amount: '500.00', currency: 'EUR' },
                            credit_debit_indicator: indicator,
                            booking_date: enableBankingDaysAgo(daysAgo),
                            creditor: null,
                            remittance_information: ['Eigenes Konto']
                        })
                    ]
                }));
            };
            stubLeg('uid-sender', 'DBIT', 4);
            stubLeg('uid-receiver', 'CRDT', 1);
            const syncAndRepair = Effect.gen(function* () {
                yield* makeEnableBankingSyncStale(sender.sync.id);
                yield* makeEnableBankingSyncStale(receiver.sync.id);
                yield* service.sync();
                for (const transaction of yield* fetchEnableBankingTransactions()) {
                    yield* repair.repair({
                        operatedAtFrom: transaction.operatedAt,
                        operatedAtTo: transaction.operatedAt,
                        transactionIds: [transaction.id]
                    });
                }

                return yield* fetchEnableBankingTransactions();
            });
            const synced = yield* syncAndRepair;
            const [canonical] = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            expect(canonical.fromAccountId).toBe(sender.account.id);
            expect(canonical.toAccountId).toBe(receiver.account.id);
            expect(synced.map(transaction => transaction.consolidationParentTransactionId)).toEqual([canonical.id, canonical.id]);
            expect(yield* syncAndRepair).toEqual(synced);
            expect(yield* repair.repair()).toBe(0);
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );
});

describe('own transfer detector', () => {
    it('rejects an alphanumeric payment identifier as a card suffix', () => {
        expect(ownTransferDetector.matchesAccount('PAYPAL *1234ABCD', { externalId: null, title: 'Visa •1234' })).toBe(false);
    });
    bunIt.each(['1234', '991234', '*1234', '***1234', 'abcdefghijkl1234'])('rejects the non card-shaped external id %s', externalId => {
        expect(ownTransferDetector.matchesAccount('Переказ на картку *1234', { externalId, title: 'Savings' })).toBe(false);
    });
    bunIt.each(['4731 **** **** 1234', '537541******1234', '5375****1234', '4731123412341234'])(
        'accepts the card-shaped external id %s',
        externalId => {
            expect(ownTransferDetector.matchesAccount('Переказ на картку *1234', { externalId, title: 'Savings' })).toBe(true);
        }
    );
    bunIt.each(['SQ *1234 COFFEE', 'PAYPAL *1234 SHOP', 'UBER *1234 TRIP'])('rejects the merchant descriptor %s as a card mask', title => {
        expect(ownTransferDetector.matchesAccount(title, { externalId: null, title: 'Visa •1234' })).toBe(false);
    });
    bunIt.each([
        'Переказ на картку *1234',
        'To card •1234',
        'Переказ на картку *1234 через Приват24',
        'To card *1234 Ivan',
        'Переказ *1234 Іван',
        '****1234 Переказ'
    ])('matches the account title mask for %s', title => {
        expect(ownTransferDetector.matchesAccount(title, { externalId: null, title: 'Visa •1234' })).toBe(true);
    });
    bunIt.each(['400000****2468', '*2468', '****2468', '•2468', 'Зі своєї картки *2468'])(
        'matches the account title mask for %s',
        title => {
            expect(ownTransferDetector.matchesAccount(title, { externalId: 'fixture-mono-id', title: 'Monobank Black •2468' })).toBe(true);
        }
    );
    bunIt.each([
        'Олена Коваленко',
        'Kovalenko Olena',
        'own card *9999',
        'Зі своєї картки *9999',
        'propre compte',
        'eigenes Konto',
        'cuenta propia',
        'Відкриття депозиту',
        'deposit closing',
        'P24 *Kovalenko Olena'
    ])('recognizes own movement signal %s', title => {
        expect(ownTransferDetector.matches(title, ['Коваленко Олена'])).toBe(true);
    });
    bunIt.each([
        'Amy Cardenas',
        'Tommy Card Shop',
        'Brown Accountants',
        'Top up my card Uber',
        'Поповнення на мою картку Uber',
        'Tax 2024'
    ])('rejects unrelated title %s', title => {
        expect(ownTransferDetector.matches(title, ['Коваленко Олена'])).toBe(false);
        expect(ownTransferDetector.matchesAbbreviatedName(title, ['Коваленко Олена'])).toBe(false);
    });
});
