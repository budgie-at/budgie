import {
    AccountEntityTable,
    AccountTypeEnum,
    ATM_CASH_WITHDRAWAL_MCC,
    CategorySourceEnum,
    ExternalSourceEnum,
    PRECISION,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import {
    expectSourcesRestored,
    expectSourceStateRestored,
    fetchLedgerBalances,
    snapshotSourceState
} from '../harness/consolidation-revert-audit';
import { IBAN_BRIDGE_TRANSFER_MCC, parentConsolidationSource } from '../harness/iban-bridge-topology';
import { expectSecondConsolidationRunStable, runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const AMOUNT = 10 * PRECISION;
const OPERATED_AT = new Date('2026-05-20T10:00:00');
const SECOND = 1000;
const MINUTE = 60 * SECOND;

const after = (milliseconds: number) => new Date(OPERATED_AT.getTime() + milliseconds);

const seedTransfer = (sourceAccountId: number, targetAccountId: number, milliseconds = 0) =>
    testSeedService.directTransfer({
        exchangeRate: 1,
        operatedAt: after(milliseconds),
        sourceAccountId,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId,
        targetAmount: AMOUNT,
        toIban: null
    });

const seedEntry = (transactionId: number, accountId: number, type: TransactionEntryTypeEnum, amount: number) =>
    testDb.insert(TransactionEntryEntityTable).values({ accountId, amount, transactionId, type });

const seedAccounts = () =>
    Effect.gen(function* () {
        const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
        const { fromAccount, toAccount } = yield* testSeedService.accountPair();
        const side = (accountId: number) => ({ accountId, amount: AMOUNT, mccCategoryId });
        const rows = {
            expense: (externalId = 'out-0', milliseconds = 4 * SECOND) =>
                testSeedService.bankPairExpense({ externalId, operatedAt: after(milliseconds) }, side(fromAccount.id)),
            income: (externalId = 'in-0', milliseconds = 5 * SECOND) =>
                testSeedService.bankPairIncome({ externalId, operatedAt: after(milliseconds) }, side(toAccount.id)),
            transfer: (milliseconds = 0) => seedTransfer(fromAccount.id, toAccount.id, milliseconds)
        };
        const balances = fetchLedgerBalances([fromAccount.id, toAccount.id]).pipe(
            Effect.map(accounts => accounts.map(([, amount]) => amount))
        );

        return { ...rows, balances, fromAccount, toAccount };
    });

const seedBankTransfer = ({ bankExpense, bankIncome, isForeign, typedTarget }: (typeof BANK_AMOUNT_CASES)[number]) =>
    Effect.gen(function* () {
        const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
        const euro = yield* testSeedService.instrument({ code: 'EUR', name: 'Euro', symbol: '€' });
        const fromAccount = yield* testSeedService.bankSyncAccount(
            'Bank •0356',
            isForeign ? ExternalSourceEnum.MONOBANK : ExternalSourceEnum.PRIVATBANK,
            'UA11111110356',
            ...(isForeign ? [euro.id] : [])
        );
        const toAccount = yield* testSeedService.bankSyncAccount('Bank •5524', ExternalSourceEnum.PRIVATBANK, 'UA11111115524');

        return {
            balances: fetchLedgerBalances([fromAccount.id, toAccount.id]).pipe(
                Effect.map(accounts => accounts.map(([, amount]) => amount))
            ),
            expense: Effect.gen(function* () {
                const { id } = yield* testSeedService.bankPairExpense(
                    { externalId: 'out-0', operatedAt: after(4 * SECOND) },
                    {
                        accountId: fromAccount.id,
                        amount: bankExpense,
                        exchangeRate: isForeign ? bankExpense / bankIncome : 1,
                        mccCategoryId
                    }
                );
                yield* testSeedService.updateTransaction(id, { title: 'На свою картку *5524' });
            }),
            income: Effect.gen(function* () {
                const { id } = yield* testSeedService.bankPairIncome(
                    { externalId: 'in-0', operatedAt: after(5 * SECOND) },
                    { accountId: toAccount.id, amount: bankIncome, mccCategoryId }
                );
                yield* testSeedService.updateTransaction(id, { title: 'Зі своєї картки *0356' });
            }),
            transfer: testSeedService.directTransfer({
                exchangeRate: bankExpense / typedTarget,
                operatedAt: OPERATED_AT,
                sourceAccountId: fromAccount.id,
                sourceAmount: bankExpense,
                sourceEntryExchangeRate: bankExpense / typedTarget,
                targetAccountId: toAccount.id,
                targetAmount: typedTarget,
                toIban: null
            })
        };
    });

const seedTransferAndExpenseByIban = Effect.gen(function* () {
    const { fromAccount, toAccount } = yield* testSeedService.accountPair('AT001', 'AT002');
    yield* seedTransfer(fromAccount.id, toAccount.id);
    const expense = yield* testSeedService.bankPairExpense(
        { externalId: 'out-0', operatedAt: after(4 * SECOND) },
        { accountId: fromAccount.id, amount: AMOUNT, toIban: 'AT002' }
    );

    return { expense, fromAccount, toAccount };
});

const consolidateNewRow = Effect.andThen(rebuildStoredBalances, runConsolidation());

const fetchParentId = (transactionId: number) =>
    testQueryService.fetchTransactionById(transactionId).pipe(Effect.map(transaction => transaction.consolidationParentTransactionId));

const setMccCategory = (transactionId: number, mccCategoryId: number | null) =>
    testDb.update(TransactionEntryEntityTable).set({ mccCategoryId }).where(eq(TransactionEntryEntityTable.transactionId, transactionId));

const moveToOtherAccount = (transactionId: number) =>
    Effect.gen(function* () {
        const { id: accountId } = yield* testSeedService.bankSyncAccount('Other', ExternalSourceEnum.MONOBANK, null);

        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ accountId })
            .where(eq(TransactionEntryEntityTable.transactionId, transactionId));
    });

const ARRIVAL_ORDERS = [
    ['transfer', 'expense', 'income'],
    ['transfer', 'income', 'expense'],
    ['expense', 'transfer', 'income'],
    ['income', 'transfer', 'expense'],
    ['expense', 'income', 'transfer'],
    ['income', 'expense', 'transfer']
] as const;

const BANK_AMOUNT_CASES = [
    {
        name: 'the bank used another exchange rate',
        bankExpense: 803.14 * PRECISION,
        bankIncome: 41_000 * PRECISION,
        isForeign: true,
        typedTarget: 40_900 * PRECISION
    },
    {
        name: 'the bank kept a fee',
        bankExpense: 10_300 * PRECISION,
        bankIncome: 10_000 * PRECISION,
        isForeign: false,
        typedTarget: 10_300 * PRECISION
    }
] as const;

layer(TestLayer)('consolidation/existing-transfer-expense-duplicate', it => {
    it.effect('counts a manual transfer once when both bank rows arrive together', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            const ids = [(yield* transfer()).id, (yield* expense()).id, (yield* income()).id];

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
            expect(new Set(yield* Effect.forEach(ids, fetchParentId)).size).toBe(1);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect.each(ARRIVAL_ORDERS)('counts a manual transfer once when the rows arrive as %s, %s, %s', order =>
        Effect.gen(function* () {
            const seeded = yield* seedAccounts();
            const ids = yield* Effect.forEach(order, (row, index) =>
                Effect.gen(function* () {
                    const seededRow = yield* seeded[row]();
                    const arrived = new Set<string>(order.slice(0, index + 1));
                    const hasTransfer = arrived.has('transfer');

                    yield* consolidateNewRow;

                    expect(yield* seeded.balances).toEqual([
                        hasTransfer || arrived.has('expense') ? -AMOUNT : 0,
                        hasTransfer || arrived.has('income') ? AMOUNT : 0
                    ]);

                    return seededRow;
                })
            );

            expect(new Set(yield* Effect.forEach(ids, ({ id }) => fetchParentId(id))).size).toBe(1);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect('counts a manual transfer once while only the bank expense has arrived', () =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect.each(ARRIVAL_ORDERS)('keeps a second real expense after the rows arrive as %s, %s, %s', order =>
        Effect.gen(function* () {
            const seeded = yield* seedAccounts();

            yield* Effect.forEach(order, row => seeded[row]().pipe(Effect.tap(() => consolidateNewRow)));

            const second = yield* seeded.expense('out-1', 30 * MINUTE);
            yield* consolidateNewRow;
            yield* consolidateNewRow;

            expect(yield* seeded.balances).toEqual([-2 * AMOUNT, AMOUNT]);
            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );

    it.effect('keeps the second of two real expenses that arrive together', () =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            const second = yield* expense('out-1', 30 * MINUTE);

            yield* runConsolidation();
            yield* runConsolidation();

            expect(yield* balances).toEqual([-2 * AMOUNT, AMOUNT]);
            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );

    it.effect.each(ARRIVAL_ORDERS)('restores every row when the user separates %s, %s, %s once', order =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const seeded = yield* seedAccounts();
            const ids = (yield* Effect.forEach(order, row => seeded[row]())).map(({ id }) => id);

            const snapshots = yield* snapshotSourceState(ids);
            yield* runConsolidation();
            yield* runConsolidation();

            yield* transactionService.revertConsolidationByUser((yield* fetchParentId(ids[0])) ?? 0);

            yield* expectSourcesRestored(ids);
            yield* expectSourceStateRestored(snapshots);
            expect(yield* seeded.balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);

            yield* runConsolidation();
            yield* runConsolidation();

            expect(yield* seeded.balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('absorbs a late bank expense when only that row is in scope', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* income();
            yield* runConsolidation();
            const late = yield* expense();
            yield* rebuildStoredBalances;

            yield* runConsolidation({ operatedAtFrom: after(-60 * MINUTE), operatedAtTo: after(60 * MINUTE), transactionIds: [late.id] });

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect('absorbs a late bank expense in scope although an income out of scope also fits the transfer', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            const bankIncome = yield* income();
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ toIban: 'DE999' })
                .where(eq(TransactionEntryEntityTable.transactionId, bankIncome.id));
            yield* transfer();
            const { id } = yield* expense();
            yield* rebuildStoredBalances;

            yield* runConsolidation({ operatedAtFrom: after(-MINUTE), operatedAtTo: after(MINUTE), transactionIds: [id] });

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect('counts two manual transfers and their four bank rows as two transfers', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            yield* income();
            yield* transfer(60 * MINUTE);
            yield* expense('out-1', 60 * MINUTE + 4 * SECOND);
            yield* income('in-1', 60 * MINUTE + 5 * SECOND);

            yield* runConsolidation();
            yield* runConsolidation();

            expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect('counts three identical transfers and expenses as three transfers in one run', () =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            yield* Effect.replicateEffect(transfer(), 3);
            yield* Effect.forEach(['out-0', 'out-1', 'out-2'], externalId => expense(externalId, 0));

            yield* runConsolidation();

            expect(yield* balances).toEqual([-3 * AMOUNT, 3 * AMOUNT]);
        })
    );

    it.effect.each(ARRIVAL_ORDERS)('counts a transfer once when the income has no category and the rows arrive as %s, %s, %s', order =>
        Effect.gen(function* () {
            const seeded = yield* seedAccounts();

            yield* Effect.forEach(order, row =>
                Effect.gen(function* () {
                    const { id } = yield* seeded[row]();
                    yield* row === 'income' ? setMccCategory(id, null) : Effect.void;
                    yield* consolidateNewRow;
                })
            );

            expect(yield* seeded.balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'both have a category', uncategorized: [] },
        { name: 'the first has no category', uncategorized: [0] },
        { name: 'the second has no category', uncategorized: [1] },
        { name: 'neither has a category', uncategorized: [0, 1] }
    ])('keeps a second real income when $name', ({ uncategorized }) =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            const incomes = [yield* income(), yield* income('in-1', 30 * MINUTE)];
            yield* Effect.forEach(uncategorized, index => setMccCategory(incomes[index].id, null));

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect('takes the closest bank pair when a transfer is entered after a second real income', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* expense();
            yield* income();
            yield* consolidateNewRow;
            yield* income('in-1', 30 * MINUTE);
            yield* transfer();

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('settles two transfers that are ten minutes apart in one run', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* transfer(10 * MINUTE);
            yield* expense('out-0', 9 * MINUTE);
            yield* income('in-0', 9 * MINUTE + SECOND);
            yield* expense('out-1', 10 * MINUTE + SECOND);
            yield* income('in-1', 10 * MINUTE + 2 * SECOND);

            yield* runConsolidation();

            expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('keeps all the money of an income that is split into several entries', () =>
        Effect.gen(function* () {
            const { balances, expense, income, toAccount, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            const split = yield* income();
            yield* seedEntry(split.id, toAccount.id, TransactionEntryTypeEnum.DEBIT, 3 * PRECISION);
            yield* setMccCategory(split.id, null);

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT + 3 * PRECISION]);
        })
    );

    it.effect('keeps an income that the user gave a category', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            const salary = yield* income();
            const category = yield* testSeedService.category('Salary');
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ categoryId: category.id, categorySource: CategorySourceEnum.USER, mccCategoryId: null })
                .where(eq(TransactionEntryEntityTable.transactionId, salary.id));

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('keeps an uncategorized income next to an older nested merge without a manual transfer', () =>
        Effect.gen(function* () {
            const { balances, expense, fromAccount, income, toAccount } = yield* seedAccounts();
            const bankExpense = yield* expense();
            yield* income();
            yield* runConsolidation();
            const innerId = (yield* fetchParentId(bankExpense.id)) ?? 0;
            const outer = yield* seedTransfer(fromAccount.id, toAccount.id);
            const updateTransaction = (id: number, values: Partial<typeof TransactionEntityTable.$inferInsert>) =>
                testDb.update(TransactionEntityTable).set(values).where(eq(TransactionEntityTable.id, id));
            yield* updateTransaction(outer.id, { consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR });
            yield* updateTransaction(innerId, { consolidationParentTransactionId: outer.id });
            yield* setMccCategory((yield* income('in-1')).id, null);

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('keeps an uncategorized income that came from another account', () =>
        Effect.gen(function* () {
            const { toAccount } = yield* seedTransferAndExpenseByIban;
            const other = yield* testSeedService.bankPairIncome(
                { externalId: 'other', operatedAt: after(5 * SECOND) },
                { accountId: toAccount.id, amount: AMOUNT, toIban: 'DE999' }
            );

            yield* runConsolidation();

            expect(yield* fetchParentId(other.id)).toBeNull();
        })
    );

    it.effect.each([
        { name: 'keeps an expense sent to another own account', row: 'expense', iban: null, ownIban: 'AT003', isKept: true },
        { name: 'takes an expense sent to an unknown IBAN', row: 'expense', iban: null, ownIban: null, isKept: false },
        { name: 'takes an expense when two accounts share the IBAN', row: 'expense', iban: 'AT003', ownIban: 'AT003', isKept: false },
        { name: 'keeps an income from another own account', row: 'income', iban: null, ownIban: 'AT003', isKept: true },
        { name: 'takes an income from an unknown IBAN', row: 'income', iban: null, ownIban: null, isKept: false },
        { name: 'takes an income when two accounts share the IBAN', row: 'income', iban: 'AT003', ownIban: 'AT003', isKept: false }
    ] as const)('$name', ({ row, iban, ownIban, isKept }) =>
        Effect.gen(function* () {
            const seeded = yield* seedAccounts();
            const { toAccount: ownAccount } = yield* testSeedService.accountPair();
            const { id: otherSideId } = row === 'expense' ? seeded.toAccount : seeded.fromAccount;
            yield* testDb.update(AccountEntityTable).set({ iban }).where(eq(AccountEntityTable.id, otherSideId));
            yield* testDb.update(AccountEntityTable).set({ iban: ownIban }).where(eq(AccountEntityTable.id, ownAccount.id));
            yield* seeded.transfer();
            if (row === 'income') {
                yield* seeded.expense();
            }
            const { id } = yield* seeded[row]();
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ toIban: 'AT003', ...(row === 'income' && { mccCategoryId: null }) })
                .where(eq(TransactionEntryEntityTable.transactionId, id));

            yield* runConsolidation();

            expect(isDefined(yield* fetchParentId(id))).toBe(!isKept);
        })
    );

    it.effect('takes an uncategorized expense that was sent to the target account', () =>
        Effect.gen(function* () {
            const { expense } = yield* seedTransferAndExpenseByIban;

            yield* runConsolidation();

            expect(yield* fetchParentId(expense.id)).not.toBeNull();
        })
    );

    it.effect('takes the replacement of a deleted bank expense', () =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            yield* transfer();
            const deleted = yield* expense();
            yield* runConsolidation();
            yield* testDb.update(TransactionEntityTable).set({ deletedAt: OPERATED_AT }).where(eq(TransactionEntityTable.id, deleted.id));
            yield* expense('out-1');

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect.each([
        { type: AccountTypeEnum.CASH, expected: [-AMOUNT, AMOUNT] },
        { type: AccountTypeEnum.BANK, expected: [-2 * AMOUNT, AMOUNT] }
    ])('counts a cash withdrawal next to a transfer to a $type account correctly', ({ expected, type }) =>
        Effect.gen(function* () {
            const { balances, expense, toAccount, transfer } = yield* seedAccounts();
            yield* testDb.update(AccountEntityTable).set({ type }).where(eq(AccountEntityTable.id, toAccount.id));
            yield* transfer();
            yield* setMccCategory((yield* expense()).id, (yield* testQueryService.findMccByCode(ATM_CASH_WITHDRAWAL_MCC)).id);

            yield* runConsolidation();

            expect(yield* balances).toEqual(expected);
        })
    );

    it.effect('takes the expense sent to the target account, not one sent to somebody else', () =>
        Effect.gen(function* () {
            const { fromAccount, toAccount } = yield* testSeedService.accountPair('AT001', 'AT002');
            const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
            const seedExpense = (externalId: string, toIban: string, milliseconds: number) =>
                testSeedService.bankPairExpense(
                    { externalId, operatedAt: after(milliseconds) },
                    { accountId: fromAccount.id, amount: AMOUNT, mccCategoryId, toIban }
                );
            yield* seedTransfer(fromAccount.id, toAccount.id);
            const other = yield* seedExpense('other', 'DE999', MINUTE);
            const own = yield* seedExpense('own', 'AT002', 5 * MINUTE);

            yield* runConsolidation();

            expect(yield* fetchParentId(other.id)).toBeNull();
            expect(yield* fetchParentId(own.id)).not.toBeNull();
        })
    );

    it.effect('keeps a second manual transfer next to a bank pair that already covers the first', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* expense();
            yield* income();
            yield* runConsolidation();
            yield* transfer();
            yield* transfer(30 * MINUTE);

            yield* consolidateNewRow;
            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('counts the transfer once when the bank pair matches by IBAN and has no transfer category', () =>
        Effect.gen(function* () {
            const { fromAccount, toAccount } = yield* seedTransferAndExpenseByIban;
            yield* testSeedService.bankPairIncome(
                { externalId: 'in-0', operatedAt: after(5 * SECOND) },
                { accountId: toAccount.id, amount: AMOUNT }
            );

            yield* runConsolidation();

            expect(yield* fetchLedgerBalances([fromAccount.id, toAccount.id])).toEqual([
                [fromAccount.id, -AMOUNT],
                [toAccount.id, AMOUNT]
            ]);
        })
    );

    it.effect.each([
        { name: 'was converted from a bank row', change: { externalSource: ExternalSourceEnum.MONOBANK, externalId: 'converted' } },
        { name: 'is a brokerage trade', change: { externalSource: ExternalSourceEnum.MANUAL } },
        { name: 'was imported from CSV', change: { externalSource: ExternalSourceEnum.CSV } }
    ])('keeps a bank expense next to a transfer that $name', ({ change }) =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            const existing = yield* transfer();
            yield* testDb.update(TransactionEntityTable).set(change).where(eq(TransactionEntityTable.id, existing.id));
            const real = yield* expense();

            yield* runConsolidation();

            expect(yield* balances).toEqual([-2 * AMOUNT, AMOUNT]);
            expect(yield* fetchParentId(real.id)).toBeNull();
        })
    );

    it.effect.each([
        { name: 'has no bank ID', change: { externalId: null } },
        { name: 'was entered by hand', change: { externalId: null, externalSource: null } },
        { name: 'is 3 hours later', change: { operatedAt: after(180 * MINUTE) } }
    ])('keeps an expense that $name', ({ change }) =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            yield* transfer();
            const real = yield* expense();
            yield* testDb.update(TransactionEntityTable).set(change).where(eq(TransactionEntityTable.id, real.id));

            yield* runConsolidation();

            expect(yield* balances).toEqual([-2 * AMOUNT, AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'a card purchase', mcc: '5411' },
        { name: 'a rent payment', mcc: '6513' },
        { name: 'a broker payment', mcc: '6211' }
    ])('keeps $name of the same amount', ({ mcc }) =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* setMccCategory((yield* expense()).id, (yield* testQueryService.findMccByCode(mcc)).id);

            yield* runConsolidation();

            expect(yield* balances).toEqual([-2 * AMOUNT, AMOUNT]);
        })
    );

    it.effect('keeps the money of an expense that is split into several entries', () =>
        Effect.gen(function* () {
            const { balances, expense, fromAccount, transfer } = yield* seedAccounts();
            yield* transfer();
            const split = yield* expense();
            yield* seedEntry(split.id, fromAccount.id, TransactionEntryTypeEnum.CREDIT, 3 * PRECISION);
            const before = yield* balances;

            yield* consolidateNewRow;

            expect(yield* balances).toEqual(before);
        })
    );

    it.effect.each([
        { name: 'only the bank expense has it', hasManualFee: false, expected: -11 * PRECISION },
        { name: 'both rows have it, so they stay apart', hasManualFee: true, expected: -22 * PRECISION }
    ])('never counts a fee twice when $name', ({ expected, hasManualFee }) =>
        Effect.gen(function* () {
            const { balances, expense, fromAccount, transfer } = yield* seedAccounts();
            const manual = yield* transfer();
            const bank = yield* expense();
            yield* seedEntry(bank.id, fromAccount.id, TransactionEntryTypeEnum.FEE, PRECISION);

            if (hasManualFee) {
                yield* seedEntry(manual.id, fromAccount.id, TransactionEntryTypeEnum.FEE, PRECISION);
            }

            yield* consolidateNewRow;
            yield* consolidateNewRow;

            expect(yield* balances).toEqual([expected, AMOUNT]);
        })
    );

    it.effect.each(BANK_AMOUNT_CASES)('keeps the bank amounts of a transfer entered with another amount when $name', bankCase =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedBankTransfer(bankCase);
            yield* transfer;
            yield* expense;
            yield* income;

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-bankCase.bankExpense, bankCase.bankIncome]);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect.each(ARRIVAL_ORDERS)('keeps the bank amounts of a currency exchange when the rows arrive as %s, %s, %s', order =>
        Effect.gen(function* () {
            const [exchange] = BANK_AMOUNT_CASES;
            const seeded = yield* seedBankTransfer(exchange);

            yield* Effect.forEach(order, row => Effect.andThen(seeded[row], consolidateNewRow));

            expect(yield* seeded.balances).toEqual([-exchange.bankExpense, exchange.bankIncome]);
        })
    );

    it.effect('leaves a bank expense to the income of the account it really went to', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            const real = [yield* expense(), yield* income()];
            yield* moveToOtherAccount(real[1].id);

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-2 * AMOUNT, AMOUNT]);
            expect(new Set(yield* Effect.forEach(real, ({ id }) => fetchParentId(id))).size).toBe(1);
        })
    );

    it.effect('gives the expense to a transfer that already has its income, not to an income on a third account', () =>
        Effect.gen(function* () {
            const { balances, expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* income();
            yield* consolidateNewRow;
            const other = yield* income('in-1');
            yield* moveToOtherAccount(other.id);
            yield* expense();

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
            expect(yield* fetchParentId(other.id)).toBeNull();
        })
    );

    it.effect('keeps an expense next to a transfer from an account to itself', () =>
        Effect.gen(function* () {
            const { expense, fromAccount } = yield* seedAccounts();
            yield* seedTransfer(fromAccount.id, fromAccount.id);
            const real = yield* expense();

            yield* runConsolidation();

            expect(yield* fetchParentId(real.id)).toBeNull();
        })
    );

    it.effect('keeps a second manual transfer next to an old transfer that only holds a bank income', () =>
        Effect.gen(function* () {
            const { fromAccount, income, toAccount, transfer } = yield* seedAccounts();
            const old = yield* seedTransfer(fromAccount.id, toAccount.id);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR })
                .where(eq(TransactionEntityTable.id, old.id));
            yield* parentConsolidationSource((yield* income()).id, old.id);
            const second = yield* transfer(5 * MINUTE);

            yield* consolidateNewRow;

            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );

    it.effect('leaves the expense of a currency exchange to its own income when another income fits the transfer', () =>
        Effect.gen(function* () {
            const { fromAccount, income, transfer } = yield* seedAccounts();
            const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
            const euro = yield* testSeedService.instrument({ code: 'EUR', name: 'Euro', symbol: '€' });
            const euroAccount = yield* testSeedService.bankSyncAccount('Euro', ExternalSourceEnum.PRIVATBANK, null, euro.id);
            yield* testDb
                .update(AccountEntityTable)
                .set({ externalSource: ExternalSourceEnum.MONOBANK })
                .where(eq(AccountEntityTable.id, fromAccount.id));
            const manual = yield* transfer();
            yield* income();
            const exchange = [
                yield* testSeedService.bankPairExpense(
                    { externalId: 'out-0', operatedAt: after(SECOND) },
                    { accountId: fromAccount.id, amount: AMOUNT, exchangeRate: 4, mccCategoryId }
                ),
                yield* testSeedService.bankPairIncome(
                    { externalId: 'in-1', operatedAt: after(2 * SECOND) },
                    { accountId: euroAccount.id, amount: AMOUNT / 4, mccCategoryId }
                )
            ];

            yield* consolidateNewRow;

            const [exchangeId, exchangeIncomeId] = yield* Effect.forEach(exchange, ({ id }) => fetchParentId(id));
            expect(exchangeId).not.toBeNull();
            expect(exchangeId).toBe(exchangeIncomeId);
            expect(exchangeId).not.toBe(yield* fetchParentId(manual.id));
        })
    );

    it.effect('leaves the expense to an income on a third account that names the sending account', () =>
        Effect.gen(function* () {
            const { fromAccount, toAccount } = yield* testSeedService.accountPair('AT001', 'AT002');
            const other = yield* testSeedService.bankSyncAccount('Other', ExternalSourceEnum.ERSTE, 'AT003');
            const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
            const manual = yield* seedTransfer(fromAccount.id, toAccount.id);
            yield* testSeedService.bankPairIncome(
                { externalId: 'in-0', operatedAt: after(5 * SECOND) },
                { accountId: toAccount.id, amount: AMOUNT, mccCategoryId }
            );
            const pair = [
                yield* testSeedService.bankPairExpense(
                    { externalId: 'out-0', operatedAt: after(SECOND) },
                    { accountId: fromAccount.id, amount: AMOUNT, mccCategoryId }
                ),
                yield* testSeedService.bankPairIncome(
                    { externalId: 'in-1', operatedAt: after(2 * SECOND) },
                    { accountId: other.id, amount: AMOUNT, mccCategoryId, toIban: 'AT001' }
                )
            ];

            yield* consolidateNewRow;

            const [expenseParentId, incomeParentId] = yield* Effect.forEach(pair, ({ id }) => fetchParentId(id));
            expect(expenseParentId).not.toBeNull();
            expect(expenseParentId).toBe(incomeParentId);
            expect(expenseParentId).not.toBe(yield* fetchParentId(manual.id));
        })
    );

    it.effect('leaves an uncategorized refund to its purchase', () =>
        Effect.gen(function* () {
            const { expense, income, toAccount, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            const purchase = yield* testSeedService.bankPairExpense(
                { externalId: 'coffee', operatedAt: after(-MINUTE) },
                { accountId: toAccount.id, amount: AMOUNT, mccCategoryId: null }
            );
            yield* testSeedService.updateTransaction(purchase.id, { title: 'Coffee Shop' });
            const refund = yield* income('refund', 10 * MINUTE);
            yield* setMccCategory(refund.id, null);
            yield* testSeedService.updateTransaction(refund.id, { title: 'Повернення платежу Coffee Shop' });

            yield* consolidateNewRow;

            expect(yield* fetchParentId(refund.id)).toBe(purchase.id);
        })
    );

    it.effect('keeps an uncategorized refund with an English title next to a merged transfer', () =>
        Effect.gen(function* () {
            const { expense, income, transfer } = yield* seedAccounts();
            yield* transfer();
            yield* expense();
            const refund = yield* income('refund', 10 * MINUTE);
            yield* setMccCategory(refund.id, null);
            yield* testSeedService.updateTransaction(refund.id, { title: 'REFUND AMAZON' });

            yield* consolidateNewRow;

            expect(yield* fetchParentId(refund.id)).toBeNull();
        })
    );

    it.effect.each(ARRIVAL_ORDERS)(
        'counts a transfer once when a rule gave the income a category, it names the sender and the rows arrive as %s, %s, %s',
        order =>
            Effect.gen(function* () {
                const { fromAccount, toAccount } = yield* testSeedService.accountPair('AT001', 'AT002');
                const category = yield* testSeedService.category('Income');
                const rows = {
                    expense: testSeedService.bankPairExpense(
                        { externalId: 'out-0', operatedAt: after(4 * SECOND) },
                        { accountId: fromAccount.id, amount: AMOUNT, toIban: 'AT002' }
                    ),
                    income: testSeedService
                        .bankPairIncome(
                            { externalId: 'in-0', operatedAt: after(5 * SECOND) },
                            { accountId: toAccount.id, amount: AMOUNT, toIban: 'AT001' }
                        )
                        .pipe(
                            Effect.tap(({ id }) =>
                                testDb
                                    .update(TransactionEntryEntityTable)
                                    .set({ categoryId: category.id, categorySource: CategorySourceEnum.RULE })
                                    .where(eq(TransactionEntryEntityTable.transactionId, id))
                            )
                        ),
                    transfer: seedTransfer(fromAccount.id, toAccount.id)
                };

                yield* Effect.forEach(order, row => Effect.andThen(rows[row], consolidateNewRow));

                const balances = yield* fetchLedgerBalances([fromAccount.id, toAccount.id]);
                expect(balances.map(([, amount]) => amount)).toEqual([-AMOUNT, AMOUNT]);
                yield* expectSecondConsolidationRunStable();
            })
    );

    it.effect('keeps a manual transfer whose received amount fits neither side of the bank pair', () =>
        Effect.gen(function* () {
            const { balances, expense, fromAccount, income, toAccount } = yield* seedAccounts();
            yield* expense();
            yield* income();
            yield* consolidateNewRow;
            yield* testSeedService.directTransfer({
                exchangeRate: 2,
                operatedAt: OPERATED_AT,
                sourceAccountId: fromAccount.id,
                sourceAmount: AMOUNT,
                sourceEntryExchangeRate: 2,
                targetAccountId: toAccount.id,
                targetAmount: AMOUNT / 2,
                toIban: null
            });

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-2 * AMOUNT, 1.5 * AMOUNT]);
        })
    );

    it.effect('keeps an expense that the user gave a category', () =>
        Effect.gen(function* () {
            const { balances, expense, transfer } = yield* seedAccounts();
            const { id: categoryId } = yield* testSeedService.category('Rent');
            const rent = yield* expense();
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ categoryId, categorySource: CategorySourceEnum.USER })
                .where(eq(TransactionEntryEntityTable.transactionId, rent.id));
            yield* transfer();

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-2 * AMOUNT, AMOUNT]);
        })
    );
});
