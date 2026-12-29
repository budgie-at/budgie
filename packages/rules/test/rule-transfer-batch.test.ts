import { makeTestDatabase, resetTestDb } from '@budgie-at/test-kit';
import {
    AccountBalanceEntityTable,
    AccountTypeEnum,
    CategoryEntityTable,
    CurrencyEnum,
    Db,
    ExchangeRateEntityTable,
    HistoricalExchangeRateEntityTable,
    InstrumentEntityTable,
    RuleActionTypeEnum,
    RuleConditionFieldEnum,
    RuleConditionMatchTypeEnum,
    RuleConditionOperatorEnum,
    SyncOutboxEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable,
    TransactionTypeEnum,
    TransactionUpdatedByEnum,
    YieldKindEnum
} from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { RuleEngineService, RuleService } from '@budgie/rules';
import { expect, layer } from '@effect/vitest';
import { asc, eq, inArray } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';

import { emptyFn } from '@rnw-community/shared';

import { testDb, TestLayer, testSeedService } from './context';

type RuleRunError = Effect.Error<
    ReturnType<RuleEngineService['Service']['applyRulesToTransactionIds' | 'applyRulesToTransactions' | 'applyRuleToMatchingTransactions']>
>;

const TITLE = 'Standing order';
const PAYMENT_COUNT = 45;
const operatedAt = new Date('2026-06-02T12:00:00.000Z');
const emptyAction = { categoryId: null, tagId: null, accountId: null };

const createRule = (actions: Parameters<RuleService['Service']['create']>[0]['actions'], title = TITLE) =>
    Effect.flatMap(RuleService, ruleService =>
        ruleService.create({
            enabled: true,
            conditionMatchType: RuleConditionMatchTypeEnum.ALL,
            conditions: [
                {
                    field: RuleConditionFieldEnum.TITLE,
                    operator: RuleConditionOperatorEnum.CONTAINS,
                    value: title,
                    secondaryValue: null
                }
            ],
            actions
        })
    );

const transferTo = (accountId: number) => ({ ...emptyAction, type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId });

const applyRule = (ruleId: number) =>
    Effect.flatMap(RuleEngineService, ruleEngineService => ruleEngineService.applyRuleToMatchingTransactions(ruleId));

const countStatements = Effect.fnUntraced(function* <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    onStatement: (count: number) => void = emptyFn
) {
    const statements: string[] = [];
    const countingDatabase = yield* makeTestDatabase(testDb.$client, queryText => {
        statements.push(queryText);
        onStatement(statements.length);
    });
    const result = yield* effect.pipe(Effect.provideService(Db, countingDatabase));

    return { result, statementCount: statements.length };
});

const updateAllBalances = Effect.flatMap(AccountBalanceIncrementalService, service => service.updateAllBalances(false));

const seedPaymentsOf = Effect.fnUntraced(function* (amounts: readonly number[]) {
    const source = yield* testSeedService.account({ type: AccountTypeEnum.BANK });
    const target = yield* testSeedService.account({ type: AccountTypeEnum.CASH });
    const payments = yield* Effect.forEach(amounts, amount =>
        testSeedService.manualExpense({ accountId: source.id, amount, operatedAt, title: TITLE })
    );
    yield* updateAllBalances;
    const rule = yield* createRule([transferTo(target.id)]);

    return { payments, rule, source, target };
});

const seedPayments = seedPaymentsOf(Arr.range(1, PAYMENT_COUNT).map(index => index * 1_000_000));

const makeRandom = (seed: number) => {
    let state = seed;

    return (limit: number): number => {
        state = (state * 48_271) % 2_147_483_647;

        return state % limit;
    };
};

const seedRandomLedger = Effect.fnUntraced(function* (seed: number) {
    const random = makeRandom(seed);
    const [dollar, euro] = yield* testDb
        .select()
        .from(InstrumentEntityTable)
        .where(inArray(InstrumentEntityTable.code, [CurrencyEnum.USD, CurrencyEnum.EUR]))
        .orderBy(asc(InstrumentEntityTable.id));
    const [category] = yield* testDb.select().from(CategoryEntityTable);
    const tag = yield* testSeedService.tag('batch');
    const accounts = yield* Effect.forEach(
        [
            [AccountTypeEnum.BANK, dollar.id],
            [AccountTypeEnum.CASH, euro.id],
            [AccountTypeEnum.DEPOSIT, dollar.id],
            [AccountTypeEnum.SAVINGS, euro.id],
            [AccountTypeEnum.DEBT, dollar.id]
        ] as const,
        ([type, instrumentId], index) => testSeedService.account({ type, instrumentId, title: `Account ${index}` })
    );
    const [bank, cash, deposit, savings, debt] = accounts;

    yield* testDb.insert(ExchangeRateEntityTable).values({ baseInstrumentId: euro.id, quoteInstrumentId: dollar.id, rate: 1.1 });
    yield* testDb
        .insert(HistoricalExchangeRateEntityTable)
        .values([
            { sourceInstrumentId: euro.id, targetInstrumentId: dollar.id, rateDate: '2026-06-01', rate: 1.05 },
            { sourceInstrumentId: euro.id, targetInstrumentId: dollar.id, rateDate: '2026-06-20', rate: 1.15 }
        ])
        .onConflictDoNothing();
    yield* testSeedService.manualExpense({
        accountId: deposit.id,
        amount: 1_000_000_000,
        operatedAt,
        title: 'Funding',
        type: TransactionTypeEnum.INCOME
    });

    for (const index of Arr.range(1, 40)) {
        const accountId = [bank.id, cash.id, savings.id, deposit.id][random(4)];
        const isIncome = accountId === deposit.id || random(3) === 0;
        const payment = yield* testSeedService.manualExpense({
            accountId,
            amount: 1 + random(9_000_000),
            operatedAt: new Date(operatedAt.getTime() + random(40) * 86_400_000),
            title: TITLE,
            externalId: `payment-${index}`,
            type: isIncome ? TransactionTypeEnum.INCOME : TransactionTypeEnum.EXPENSE,
            ...(random(8) === 0 && {
                entries: [
                    { amount: 1 + random(9_000_000), categoryId: category.id },
                    { amount: 1 + random(9_000_000), categoryId: null }
                ]
            })
        });
        const yieldKinds = Object.values(YieldKindEnum);

        yield* testDb
            .update(TransactionEntityTable)
            .set({
                needsEmbedding: true,
                updatedAt: operatedAt,
                updatedBy: [null, TransactionUpdatedByEnum.USER][random(2)],
                yieldKind: yieldKinds[random(yieldKinds.length)],
                yieldSourceAccountId: bank.id,
                ...(random(12) === 0 && { deletedAt: operatedAt })
            })
            .where(eq(TransactionEntityTable.id, payment.id));
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ operationInstrumentId: euro.id, operationAmount: index })
            .where(eq(TransactionEntryEntityTable.transactionId, payment.id));

        yield* Effect.forEach(Arr.range(0, random(3)), feeIndex =>
            feeIndex === 0
                ? Effect.void
                : testSeedService.feeEntry(payment.id, `fee-${index}-${feeIndex}`, {
                      accountId: random(3) === 0 ? cash.id : accountId,
                      amount: feeIndex * 1_000
                  })
        );

        if (random(10) === 0) {
            yield* testSeedService.debtEvent(payment.id, debt.id, 1_000_000);
        }
    }

    yield* updateAllBalances;
    yield* testDb.delete(SyncOutboxEntityTable);

    return yield* createRule([
        transferTo([deposit.id, cash.id, savings.id][random(3)]),
        transferTo(bank.id),
        { ...emptyAction, type: RuleActionTypeEnum.SET_CATEGORY, categoryId: category.id },
        { ...emptyAction, type: RuleActionTypeEnum.ADD_TAG, tagId: tag.id }
    ]);
});

const snapshot = Effect.gen(function* () {
    const transactions = yield* testDb.select().from(TransactionEntityTable).orderBy(asc(TransactionEntityTable.id));
    const entries = yield* testDb.select().from(TransactionEntryEntityTable).orderBy(asc(TransactionEntryEntityTable.id));
    const balances = yield* testDb.select().from(AccountBalanceEntityTable).orderBy(asc(AccountBalanceEntityTable.accountId));
    const tags = yield* testDb.select().from(TransactionTagsEntityTable).orderBy(asc(TransactionTagsEntityTable.transactionId));
    const outbox = yield* testDb.select().from(SyncOutboxEntityTable);
    const transactionIds = new Map(transactions.map(({ id, syncId }) => [syncId, id]));

    return {
        transactions: transactions.map(({ createdAt, updatedAt, syncId, ...transaction }) => ({
            ...transaction,
            isTouched: updatedAt > operatedAt
        })),
        entries: entries.map(({ createdAt, updatedAt, syncId, ...entry }) => entry),
        balances: balances.map(({ accountId, amount }) => [accountId, amount]),
        tags: tags.map(({ transactionId, tagId, source }) => [transactionId, tagId, source]),
        outbox: outbox
            .map(({ syncId, operation, changedColumns, syncRevision }) => ({
                transactionId: transactionIds.get(syncId) ?? 0,
                operation,
                changedColumns,
                syncRevision
            }))
            .filter(({ transactionId }) => transactionId > 0)
            .sort((left, right) => left.transactionId - right.transactionId)
    };
});

layer(TestLayer.pipe(Layer.provideMerge(AccountBalanceIncrementalService.layer), Layer.provideMerge(Layer.succeed(Db, testDb))))(
    'rules transfer batch',
    it => {
        it.effect('converts many payments without a query per payment', () =>
            Effect.gen(function* () {
                const { rule } = yield* seedPayments;
                const { result, statementCount } = yield* countStatements(applyRule(rule.id));

                expect(result).toEqual({ applied: PAYMENT_COUNT, failed: 0, total: PAYMENT_COUNT });
                expect(statementCount).toBeGreaterThan(0);
                expect(statementCount).toBeLessThan(PAYMENT_COUNT);
            })
        );

        it.effect('leaves the same ledger as converting one payment at a time', () =>
            Effect.gen(function* () {
                let batchStatementCount = 0;
                let singleStatementCount = 0;

                for (const seed of Arr.range(1, 4)) {
                    yield* resetTestDb(testDb);
                    const batchRule = yield* seedRandomLedger(seed);
                    const batch = yield* countStatements(applyRule(batchRule.id));
                    const batchSnapshot = yield* snapshot;

                    yield* resetTestDb(testDb);
                    const singleRule = yield* seedRandomLedger(seed);
                    const single = yield* countStatements(Db.transaction(applyRule(singleRule.id)));

                    expect(batch.result).toEqual(single.result);
                    expect(batchSnapshot).toEqual(yield* snapshot);
                    batchStatementCount += batch.statementCount;
                    singleStatementCount += single.statementCount;
                }

                expect(batchStatementCount * 5).toBeLessThan(singleStatementCount);
            })
        );

        it.effect('books eight payments that nearly fill the exact range like one payment at a time', () =>
            Effect.gen(function* () {
                const [batch, single] = yield* Effect.forEach(
                    [applyRule, (ruleId: number) => Db.transaction(applyRule(ruleId))],
                    Effect.fnUntraced(function* (apply) {
                        yield* resetTestDb(testDb);
                        const { rule } = yield* seedPaymentsOf(Arr.replicate(1_000_000_000_000_001, 8));

                        return { result: yield* apply(rule.id), ledger: yield* snapshot };
                    })
                );

                expect(batch.result).toEqual({ applied: 8, failed: 0, total: 8 });
                expect(batch).toEqual(single);
            })
        );

        it.effect.each([
            {
                funding: 9_000_000_000_000_000,
                changes: [
                    7_199_254_740_995, -9_000_000_000_000_000, -7_199_254_740_996, 9_000_000_000_000_000, 7_199_254_740_993,
                    -7_199_254_740_992
                ]
            },
            {
                funding: 0,
                changes: [
                    9_000_000_000_000_000, 7_199_254_740_995, -9_000_000_000_000_000, -7_199_254_740_996, 9_000_000_000_000_000,
                    7_199_254_740_993, -9_000_000_000_000_000
                ]
            }
        ])('refuses a deposit overdraft that rounding would hide, funded with $funding', ({ funding, changes }) =>
            Effect.gen(function* () {
                const source = yield* testSeedService.account({ type: AccountTypeEnum.BANK });
                const deposit = yield* testSeedService.account({ type: AccountTypeEnum.DEPOSIT });
                yield* testSeedService.manualExpense({
                    accountId: deposit.id,
                    amount: funding,
                    operatedAt,
                    title: 'Funding',
                    type: TransactionTypeEnum.INCOME
                });
                yield* Effect.forEach(changes, change =>
                    testSeedService.manualExpense({
                        accountId: source.id,
                        amount: Math.abs(change),
                        operatedAt,
                        title: TITLE,
                        type: change > 0 ? TransactionTypeEnum.EXPENSE : TransactionTypeEnum.INCOME
                    })
                );
                yield* updateAllBalances;
                const rule = yield* createRule([transferTo(deposit.id)]);
                const initialSnapshot = yield* snapshot;

                expect(yield* applyRule(rule.id)).toEqual({ applied: 0, failed: changes.length, total: changes.length });
                expect(yield* snapshot).toEqual(initialSnapshot);
            })
        );

        it.effect('keeps the refusal of a batch out of the errors callers see', () =>
            Effect.sync(() => {
                const isRefusalHidden: 'TransferBatchOrderDependentError' extends RuleRunError['_tag'] ? false : true = true;

                expect(isRefusalHidden).toBe(true);
            })
        );

        it.effect('converts a payment queued twice to the account of its first match', () =>
            Effect.gen(function* () {
                const { payments, source, target } = yield* seedPayments;
                const laterTarget = yield* testSeedService.account({ type: AccountTypeEnum.CASH });
                yield* createRule([transferTo(laterTarget.id)], 'Renamed order');
                const buildInput = (title: string) => ({
                    title,
                    comment: '',
                    type: TransactionTypeEnum.EXPENSE,
                    operatedAt,
                    fromAccountId: source.id,
                    toAccountId: null,
                    exchangeRate: 1,
                    externalId: null,
                    externalSource: null,
                    updatedBy: null,
                    amount: 1,
                    tagIds: [],
                    entries: []
                });

                yield* Effect.flatMap(RuleEngineService, ruleEngineService =>
                    ruleEngineService.applyRulesToTransactions(
                        [...payments.map(({ id }) => id), payments[0].id],
                        [...payments.map(() => buildInput(TITLE)), buildInput('Renamed order')]
                    )
                );

                const [converted] = yield* testDb
                    .select()
                    .from(TransactionEntityTable)
                    .where(eq(TransactionEntityTable.id, payments[0].id));

                expect(converted).toMatchObject({ type: TransactionTypeEnum.TRANSFER, toAccountId: target.id });
            })
        );

        it.effect('converts every payment when one of them does not fit a batch', () =>
            Effect.gen(function* () {
                const { payments, rule } = yield* seedPayments;
                const stray = yield* testSeedService.account({ type: AccountTypeEnum.BANK });
                yield* testDb
                    .update(TransactionEntryEntityTable)
                    .set({ accountId: stray.id })
                    .where(eq(TransactionEntryEntityTable.transactionId, payments[0].id));

                expect(yield* applyRule(rule.id)).toEqual({ applied: PAYMENT_COUNT, failed: 0, total: PAYMENT_COUNT });
                expect(
                    yield* testDb.select().from(TransactionEntityTable).where(eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER))
                ).toHaveLength(PAYMENT_COUNT);
            })
        );

        it.effect('converts nothing when interrupted before the batch commits, and everything on the next run', () =>
            Effect.gen(function* () {
                const { rule } = yield* seedPayments;
                const initialSnapshot = yield* snapshot;

                for (const interruptedStatement of [8, 16, 24]) {
                    let interrupt: () => void = emptyFn;
                    const fiber = yield* Effect.forkChild(
                        countStatements(applyRule(rule.id), count => {
                            if (count === interruptedStatement) {
                                interrupt();
                            }
                        })
                    );
                    interrupt = () => {
                        fiber.interruptUnsafe();
                    };

                    expect(Exit.isFailure(yield* Fiber.await(fiber))).toBe(true);
                    expect(yield* snapshot).toEqual(initialSnapshot);
                }

                expect(yield* applyRule(rule.id)).toEqual({ applied: PAYMENT_COUNT, failed: 0, total: PAYMENT_COUNT });
            })
        );

        it.effect('fails only the small batch of a payment that cannot be converted', () =>
            Effect.gen(function* () {
                const { payments, rule } = yield* seedPayments;
                yield* testDb.$client.unsafe(
                    `CREATE TRIGGER refuse_payment BEFORE UPDATE ON transactions WHEN NEW.type = 'TRANSFER' AND NEW.id = ${payments[30].id} BEGIN SELECT RAISE(ABORT, 'refused'); END`
                );

                const result = yield* applyRule(rule.id);
                const converted = yield* testDb
                    .select({ id: TransactionEntityTable.id })
                    .from(TransactionEntityTable)
                    .where(eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER));

                expect(result).toEqual({ applied: 25, failed: 20, total: PAYMENT_COUNT });
                expect(converted).toHaveLength(25);
            })
        );
    }
);
