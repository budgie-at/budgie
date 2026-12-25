import {
    AccountBalanceRepository,
    AccountExternalIdEntityTable,
    convertFromMicroUnits,
    AccountEntityTable,
    AccountRepository,
    AccountTypeEnum,
    ExternalSourceEnum,
    InstrumentEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import { AccountArchiveService, TransactionTransferService } from '@budgie/ledger';
import {
    isPrivatbankOwnCardTransferTitle,
    privatbankTransactionMapper,
    SyncRepairService,
    UnpairedOwnCardTransferRepairService
} from '@budgie/sync';
import { describe, expect, it, vi } from '@effect/vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { fetchAccountBalance, fetchCachedBalanceAmount, seed, testDb, TestLayer, testQueryService } from '../../harness';
import {
    buildOwnCardRow,
    buildOwnCardStatementClient,
    makeOwnCardStatementService
} from '../../harness/file-sync/privatbank-own-card-statement';

import type { AccountEntityInterface, TransactionEntityInterface } from '@budgie/contracts';
import type { PrivatbankRowInterface } from '@budgie/sync';

const OWN_CARD_INCOME_TITLE = 'Зі своєї картки *4321';
const OWN_CARD_EXPENSE_TITLE = 'На мою картку *1234';
const THIRD_PARTY_CARD_TITLE = 'Переказ на картку';
const UNKNOWN_CARD_INCOME_TITLE = 'Зі своєї картки *9999';
const OWN_CARD_AMOUNT = 10_000_000_000;
const OWN_CARD_FEE_AMOUNT = 25_000_000;
const NEAR_LEG_AMOUNT_GAP = 200_000_000;
const SMALL_LEG_AMOUNT = 100_000_000;
const OWN_CARD_OPERATED_AT = new Date('2026-03-04T09:15:00.000Z');
const ARCHIVED_BEFORE_INCOME_AT = new Date('2026-03-01T09:15:00.000Z');
const CONVERSION_FAILURE_MESSAGE = 'conversion failed';

const seedPrivatbankCard = (cardEnding: string, instrumentId?: number) =>
    seed.account({
        title: `Privatbank •${cardEnding}`,
        type: AccountTypeEnum.BANK_SYNC,
        externalSource: ExternalSourceEnum.PRIVATBANK,
        externalId: `4000 **** **** ${cardEnding}`,
        iban: `UA00PRIVATBANK${cardEnding}`,
        ...(isDefined(instrumentId) && { instrumentId })
    });

const archiveAccount = (accountId: number, archivedAt: Date = new Date()) =>
    Effect.asVoid(testDb.update(AccountEntityTable).set({ deletedAt: archivedAt }).where(eq(AccountEntityTable.id, accountId)));

const seedOwnCardIncome = (
    accountId: number,
    title: string = OWN_CARD_INCOME_TITLE,
    operatedAt: Date = OWN_CARD_OPERATED_AT,
    externalId: string = 'privatbank-own-card-income',
    amount: number = OWN_CARD_AMOUNT
) =>
    Effect.gen(function* () {
        const income = yield* seed.bankPairIncome({ externalId, operatedAt }, { accountId, amount });

        return yield* seed.updateTransaction(income.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title });
    });

const softDeleteTransaction = (transactionId: number, deletedAt: Date = new Date()) =>
    Effect.gen(function* () {
        yield* testDb.update(TransactionEntityTable).set({ deletedAt }).where(eq(TransactionEntityTable.id, transactionId));
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ deletedAt })
            .where(eq(TransactionEntryEntityTable.transactionId, transactionId));
    });

const seedOwnCardCounterpartExpense = (accountId: number, externalId = 'privatbank-own-card-expense') =>
    Effect.gen(function* () {
        const expense = yield* seed.bankPairExpense(
            { externalId, operatedAt: OWN_CARD_OPERATED_AT },
            { accountId, amount: OWN_CARD_AMOUNT }
        );

        return yield* seed.updateTransaction(expense.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title: OWN_CARD_EXPENSE_TITLE });
    });

const seedLiveIncomeAndArchivedCard = Effect.gen(function* () {
    const liveCard = yield* seedPrivatbankCard('1234');
    const archivedCard = yield* seedPrivatbankCard('4321');
    const income = yield* seedOwnCardIncome(liveCard.id);

    return { archivedCard, income };
});

const separateAndArchiveCounterpart = Effect.fnUntraced(function* (
    income: TransactionEntityInterface,
    archivedCard: AccountEntityInterface,
    updatedBy: TransactionUpdatedByEnum | null = null
) {
    const counterpart = yield* seedOwnCardCounterpartExpense(archivedCard.id);
    yield* seed.rejectedGroup([income.id, counterpart.id]);
    yield* testDb.update(TransactionEntityTable).set({ updatedBy }).where(eq(TransactionEntityTable.id, counterpart.id));
    yield* softDeleteTransaction(counterpart.id);
    yield* archiveAccount(archivedCard.id);

    return counterpart;
});

const seedRejectedExactAndLaterExpenses = Effect.fnUntraced(function* (
    income: TransactionEntityInterface,
    archivedCard: AccountEntityInterface,
    laterExternalId: string
) {
    const exactExpense = yield* seedOwnCardCounterpartExpense(archivedCard.id);
    const laterExpense = yield* seedUnrelatedExpense(
        archivedCard.id,
        laterExternalId,
        OWN_CARD_AMOUNT,
        new Date(OWN_CARD_OPERATED_AT.getTime() + 60_000)
    );
    yield* seed.rejectedGroup([income.id, exactExpense.id]);

    return { exactExpense, laterExpense };
});

const expectSeparatedCounterpartKept = Effect.fnUntraced(function* (
    income: TransactionEntityInterface,
    counterpart: TransactionEntityInterface
) {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;

    expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(0);
    expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(0);
    expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.INCOME);
    expect(yield* testQueryService.findTransactionById(counterpart.id)).toBeDefined();
});

const seedUnrelatedExpense = (
    accountId: number,
    externalId: string,
    amount: number,
    operatedAt: Date = OWN_CARD_OPERATED_AT,
    title: string = OWN_CARD_EXPENSE_TITLE
) =>
    Effect.gen(function* () {
        const expense = yield* seed.bankPairExpense({ externalId, operatedAt }, { accountId, amount });

        return yield* seed.updateTransaction(expense.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title });
    });

const seedArchivedExpense = Effect.fnUntraced(function* (
    accountId: number,
    externalId: string,
    amount: number,
    operatedAt: Date = OWN_CARD_OPERATED_AT,
    title: string = OWN_CARD_EXPENSE_TITLE,
    deletedAt: Date = new Date()
) {
    const expense = yield* seedUnrelatedExpense(accountId, externalId, amount, operatedAt, title);

    yield* softDeleteTransaction(expense.id, deletedAt);

    return expense;
});

const seedFeeEntry = Effect.fnUntraced(function* (
    transactionId: number,
    accountId: number,
    amount: number,
    deletedAt: Date | null = new Date()
) {
    yield* testDb.insert(TransactionEntryEntityTable).values({
        transactionId,
        accountId,
        type: TransactionEntryTypeEnum.FEE,
        amount,
        externalId: null,
        exchangeRate: 1,
        toIban: null,
        categoryId: null,
        mccCategoryId: null,
        originalTransactionId: null,
        deletedAt
    });
});

const findOtherInstrumentId = Effect.gen(function* () {
    const instruments = yield* testDb.select().from(InstrumentEntityTable);

    return instruments.find(instrument => instrument.id !== 1)?.id;
});

const atOffset = (seconds: number) => new Date(OWN_CARD_OPERATED_AT.getTime() + seconds * 1000);

const seedSecondOwnCardIncomeAndArchivedExpenses = Effect.fnUntraced(function* (liveCardId: number, archivedCardId: number) {
    const secondIncome = yield* seedOwnCardIncome(liveCardId, OWN_CARD_INCOME_TITLE, atOffset(15), 'privatbank-own-card-income-second');
    const firstExpense = yield* seedArchivedExpense(archivedCardId, 'privatbank-own-card-expense-first', OWN_CARD_AMOUNT, atOffset(5));
    const secondExpense = yield* seedArchivedExpense(archivedCardId, 'privatbank-own-card-expense-second', OWN_CARD_AMOUNT, atOffset(30));

    return { firstExpense, secondExpense, secondIncome };
});

const seedArchivedOwnCardScenarioWithoutArchiving = () =>
    Effect.gen(function* () {
        const liveCard = yield* seedPrivatbankCard('1234');
        const archivedCard = yield* seedPrivatbankCard('4321');
        const income = yield* seedOwnCardIncome(liveCard.id);

        return { archivedCard, income, liveCard };
    });

const seedArchivedOwnCardScenario = () =>
    Effect.gen(function* () {
        const liveCard = yield* seedPrivatbankCard('1234');
        const archivedCard = yield* seedPrivatbankCard('4321');
        const income = yield* seedOwnCardIncome(liveCard.id);

        yield* archiveAccount(archivedCard.id);

        return { archivedCard, income, liveCard };
    });

const seedArchivedCardWithMask = (externalId: string | null, iban: string) =>
    Effect.gen(function* () {
        const archivedCard = yield* seed.account({
            title: 'Privatbank •4321',
            type: AccountTypeEnum.BANK_SYNC,
            externalSource: ExternalSourceEnum.PRIVATBANK,
            externalId,
            iban
        });

        yield* archiveAccount(archivedCard.id);

        return archivedCard;
    });

const fetchLiveExpensesFromAccount = (accountId: number) =>
    testDb
        .select()
        .from(TransactionEntityTable)
        .where(
            and(
                eq(TransactionEntityTable.type, TransactionTypeEnum.EXPENSE),
                eq(TransactionEntityTable.fromAccountId, accountId),
                isNull(TransactionEntityTable.deletedAt)
            )
        );

const expectArchivedCardRestoredWithTransferOnly = Effect.fnUntraced(function* (
    archivedCard: AccountEntityInterface,
    otherOutflowAmount: number
) {
    const cardAccounts = yield* (yield* AccountRepository).findByExternalIds([archivedCard.externalId ?? '']);

    expect(cardAccounts.map(account => account.id)).toEqual([archivedCard.id]);
    expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(0);
    expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT - otherOutflowAmount);
});

const repairThenImportArchivedCardRows = Effect.fnUntraced(function* (buildRows: (card: string) => PrivatbankRowInterface[]) {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
    const { archivedCard } = yield* seedArchivedOwnCardScenario();
    const card = archivedCard.externalId ?? '';

    yield* unpairedOwnCardTransferRepairService.repair();
    yield* (yield* makeOwnCardStatementService(buildOwnCardStatementClient(buildRows(card)))).executeImportForSelectedAccounts(
        'statement.xlsx',
        [card]
    );

    return { archivedCard, card };
});

const importCardRows = Effect.fnUntraced(function* (card: string, rows: PrivatbankRowInterface[]) {
    yield* (yield* makeOwnCardStatementService(buildOwnCardStatementClient(rows))).executeImportForSelectedAccounts('statement.xlsx', [
        card
    ]);
});

const expectNothingLeftToRepair = Effect.fnUntraced(function* () {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;

    expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(0);
    expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(0);
});

const expectRepairedFromCounterpart = Effect.fnUntraced(function* (
    archivedCard: AccountEntityInterface,
    income: TransactionEntityInterface
) {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;

    expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(1);
    expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
    expect((yield* testQueryService.findTransactionById(income.id)).fromAccountId).toBe(archivedCard.id);
});

const seedLiveOutgoingAndArchivedIncoming = Effect.fnUntraced(function* (
    outgoingAmount: number,
    incomingAmount: number,
    archivedAt: Date = new Date()
) {
    const liveCard = yield* seedPrivatbankCard('1234');
    const archivedCard = yield* seedPrivatbankCard('4321');
    const outgoing = yield* seedUnrelatedExpense(
        liveCard.id,
        'privatbank-own-card-outgoing',
        outgoingAmount,
        OWN_CARD_OPERATED_AT,
        'На мою картку *4321'
    );
    const incoming = yield* seed.bankPairIncome(
        { externalId: 'privatbank-own-card-incoming', operatedAt: OWN_CARD_OPERATED_AT },
        { accountId: archivedCard.id, amount: incomingAmount }
    );

    yield* seed.updateTransaction(incoming.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title: 'Зі своєї картки *1234' });
    yield* softDeleteTransaction(incoming.id, archivedAt);
    yield* archiveAccount(archivedCard.id, archivedAt);

    return { archivedCard, incoming, liveCard, outgoing };
});

const seedLiveIncomeAndArchivedOutgoing = Effect.fnUntraced(function* (
    incomeAmount: number,
    expenseAmount: number,
    archivedAt: Date = new Date()
) {
    const liveCard = yield* seedPrivatbankCard('1234');
    const archivedCard = yield* seedPrivatbankCard('4321');
    const income = yield* seed.bankPairIncome(
        { externalId: 'privatbank-own-card-income', operatedAt: OWN_CARD_OPERATED_AT },
        { accountId: liveCard.id, amount: incomeAmount }
    );

    yield* seed.updateTransaction(income.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title: OWN_CARD_INCOME_TITLE });

    const expense = yield* seedArchivedExpense(
        archivedCard.id,
        'privatbank-own-card-expense',
        expenseAmount,
        OWN_CARD_OPERATED_AT,
        OWN_CARD_EXPENSE_TITLE,
        archivedAt
    );

    yield* archiveAccount(archivedCard.id, archivedAt);

    return { archivedCard, expense, income, liveCard };
});

const repairOnceAndRestoreArchivedCard = Effect.fnUntraced(function* (archivedCard: AccountEntityInterface, repairedCount: number = 1) {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
    const accountArchiveService = yield* AccountArchiveService;

    expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(repairedCount);

    yield* accountArchiveService.restoreById(archivedCard.id);
});

const expectIncomeRepairedSupersedingExpense = Effect.fnUntraced(function* (
    income: TransactionEntityInterface,
    expense: TransactionEntityInterface
) {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;

    expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
    expect(yield* testQueryService.findTransactionById(expense.id)).toBeUndefined();
    expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.TRANSFER);
});

const expectIncomeConvertedAndExpenseKept = Effect.fnUntraced(function* (
    archivedCard: AccountEntityInterface,
    income: TransactionEntityInterface,
    expense: TransactionEntityInterface,
    archivedAt: Date
) {
    const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
    const accountArchiveService = yield* AccountArchiveService;

    yield* archiveAccount(archivedCard.id, archivedAt);

    expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
    expect(yield* testQueryService.findTransactionById(expense.id)).toBeDefined();
    expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.TRANSFER);

    yield* accountArchiveService.restoreById(archivedCard.id);

    expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(1);
});

describe('privatbank/own-card-transfer-repair', () => {
    it.effect('repairs an own-card income whose counterpart card account was archived', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard, income, liveCard } = yield* seedArchivedOwnCardScenario();

            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(1);
            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);

            const repaired = yield* testQueryService.findTransactionById(income.id);

            expect(repaired.type).toBe(TransactionTypeEnum.TRANSFER);
            expect(repaired.fromAccountId).toBe(archivedCard.id);
            expect(repaired.toAccountId).toBe(liveCard.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves nothing to repair after a first repair pass', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard, income } = yield* seedArchivedOwnCardScenario();

            yield* unpairedOwnCardTransferRepairService.repair();

            yield* expectNothingLeftToRepair();
            expect((yield* testQueryService.findTransactionById(income.id)).fromAccountId).toBe(archivedCard.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('counts an own-card income with a fee entry once', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const income = yield* seedOwnCardIncome(liveCard.id);

            yield* seed.feeEntry(income.id, 'privatbank-own-card-income-fee', { accountId: liveCard.id, amount: OWN_CARD_FEE_AMOUNT });
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(1);
            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('repairs an own-card income even when the counterpart was archived before it', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const income = yield* seedOwnCardIncome(liveCard.id);
            const archivedCard = yield* seedPrivatbankCard('4321');

            yield* archiveAccount(archivedCard.id, ARCHIVED_BEFORE_INCOME_AT);

            yield* expectRepairedFromCounterpart(archivedCard, income);
            yield* expectNothingLeftToRepair();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips an ambiguous archived mask regardless of archive dates', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const earlierArchivedCard = yield* seedPrivatbankCard('4321');
            const laterArchivedCard = yield* seedPrivatbankCard('4321');
            yield* seedOwnCardIncome(liveCard.id);

            yield* archiveAccount(earlierArchivedCard.id, ARCHIVED_BEFORE_INCOME_AT);
            yield* archiveAccount(laterArchivedCard.id);

            yield* expectNothingLeftToRepair();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores a maskless third-party card transfer', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const expense = yield* seed.bankPairExpense(
                { externalId: 'privatbank-third-party-expense', operatedAt: OWN_CARD_OPERATED_AT },
                { accountId: liveCard.id, amount: OWN_CARD_AMOUNT }
            );

            yield* seed.updateTransaction(expense.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title: THIRD_PARTY_CARD_TITLE });
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('repairs an own-card income whose counterpart leg was archived together with the card', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const income = yield* seedOwnCardIncome(liveCard.id);

            yield* softDeleteTransaction((yield* seedOwnCardCounterpartExpense(archivedCard.id)).id);
            yield* archiveAccount(archivedCard.id);

            yield* expectRepairedFromCounterpart(archivedCard, income);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores an own-card income whose card mask resolves to no archived account', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');

            yield* seedOwnCardIncome(liveCard.id, UNKNOWN_CARD_INCOME_TITLE);
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects when a candidate conversion fails', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const transactionTransferService = yield* TransactionTransferService;
            yield* seedArchivedOwnCardScenario();

            yield* Effect.addFinalizer(() => Effect.sync(() => vi.restoreAllMocks()));
            vi.spyOn(transactionTransferService, 'convertIncomeToTransfer').mockReturnValue(
                Effect.die(new Error(CONVERSION_FAILURE_MESSAGE))
            );

            const cause = yield* unpairedOwnCardTransferRepairService.repair().pipe(Effect.sandbox, Effect.flip);

            expect(Cause.squash(cause)).toMatchObject({ message: CONVERSION_FAILURE_MESSAGE });

            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores an own-card income that still has a live counterpart leg', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');

            yield* seedOwnCardIncome(liveCard.id);
            yield* seedOwnCardCounterpartExpense(archivedCard.id);
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches the counterpart card by external_id when its IBAN suffix differs', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedArchivedCardWithMask('4000 **** **** 4321', 'UA00PRIVATBANK9999');
            const income = yield* seedOwnCardIncome(liveCard.id);

            yield* expectRepairedFromCounterpart(archivedCard, income);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('falls back to the IBAN suffix when the counterpart card has no external_id', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedArchivedCardWithMask(null, 'UA00PRIVATBANK4321');
            const income = yield* seedOwnCardIncome(liveCard.id);

            yield* expectRepairedFromCounterpart(archivedCard, income);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('deletes the superseded counterpart leg so restoring the archived card does not double count it', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const accountArchiveService = yield* AccountArchiveService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const income = yield* seedOwnCardIncome(liveCard.id);
            const supersededExpense = yield* seedOwnCardCounterpartExpense(archivedCard.id);

            yield* softDeleteTransaction(supersededExpense.id);
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
            expect(yield* testQueryService.findTransactionById(supersededExpense.id)).toBeUndefined();

            yield* accountArchiveService.restoreById(archivedCard.id);

            const liveExpensesOnArchivedCard = yield* testDb
                .select()
                .from(TransactionEntityTable)
                .where(
                    and(
                        eq(TransactionEntityTable.type, TransactionTypeEnum.EXPENSE),
                        eq(TransactionEntityTable.fromAccountId, archivedCard.id),
                        isNull(TransactionEntityTable.deletedAt)
                    )
                );

            expect(liveExpensesOnArchivedCard).toHaveLength(0);
            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.TRANSFER);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps both legs of a repaired own-card transfer after archiving and restoring the live card', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const accountArchiveService = yield* AccountArchiveService;
            const { income, liveCard } = yield* seedArchivedOwnCardScenario();

            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);

            yield* accountArchiveService.archiveById(liveCard.id);
            yield* accountArchiveService.restoreById(liveCard.id);

            const liveLegs = yield* testDb
                .select({ accountId: TransactionEntryEntityTable.accountId })
                .from(TransactionEntryEntityTable)
                .where(and(eq(TransactionEntryEntityTable.transactionId, income.id), isNull(TransactionEntryEntityTable.deletedAt)));

            expect(liveLegs).toHaveLength(2);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips an own-card income whose archived counterpart leg the user separated from it', () =>
        Effect.gen(function* () {
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;
            const supersededExpense = yield* separateAndArchiveCounterpart(income, archivedCard);

            yield* expectSeparatedCounterpartKept(income, supersededExpense);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips an own-card income whose separated archived counterpart the user edited', () =>
        Effect.gen(function* () {
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;
            const editedExpense = yield* separateAndArchiveCounterpart(income, archivedCard, TransactionUpdatedByEnum.USER);

            yield* expectSeparatedCounterpartKept(income, editedExpense);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips an own-card income when the only unseparated archived counterpart was edited by the user', () =>
        Effect.gen(function* () {
            const accountArchiveService = yield* AccountArchiveService;
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;
            const { exactExpense, laterExpense: editedExpense } = yield* seedRejectedExactAndLaterExpenses(
                income,
                archivedCard,
                'privatbank-edited-expense'
            );
            yield* testDb
                .update(TransactionEntityTable)
                .set({ updatedBy: TransactionUpdatedByEnum.USER })
                .where(eq(TransactionEntityTable.id, editedExpense.id));
            const archivedAt = new Date();
            yield* softDeleteTransaction(exactExpense.id, archivedAt);
            yield* softDeleteTransaction(editedExpense.id, archivedAt);
            yield* archiveAccount(archivedCard.id, archivedAt);

            yield* expectSeparatedCounterpartKept(income, exactExpense);
            expect(yield* testQueryService.findTransactionById(editedExpense.id)).toBeDefined();

            yield* accountArchiveService.restoreById(archivedCard.id);

            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-2 * OWN_CARD_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs an own-card income with the other archived counterpart when the user separated it from one', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;
            const { exactExpense, laterExpense } = yield* seedRejectedExactAndLaterExpenses(
                income,
                archivedCard,
                'privatbank-later-expense'
            );
            yield* softDeleteTransaction(exactExpense.id);
            yield* softDeleteTransaction(laterExpense.id);
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.TRANSFER);
            expect(yield* testQueryService.findTransactionById(laterExpense.id)).toBeUndefined();
            expect(yield* testQueryService.findTransactionById(exactExpense.id)).toBeDefined();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('deletes only the nearest superseded counterpart leg when several qualify', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard } = yield* seedLiveIncomeAndArchivedCard;

            const farExpense = yield* seedUnrelatedExpense(
                archivedCard.id,
                'privatbank-far-expense',
                OWN_CARD_AMOUNT,
                new Date(OWN_CARD_OPERATED_AT.getTime() + 60_000)
            );
            const nearExpense = yield* seedOwnCardCounterpartExpense(archivedCard.id);

            yield* softDeleteTransaction(farExpense.id);
            yield* softDeleteTransaction(nearExpense.id);
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
            expect(yield* testQueryService.findTransactionById(nearExpense.id)).toBeUndefined();
            expect(yield* testQueryService.findTransactionById(farExpense.id)).toBeDefined();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('repairs a small own-card income despite a much larger unrelated live expense on the archived card', () =>
        Effect.gen(function* () {
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;

            yield* seedUnrelatedExpense(archivedCard.id, 'privatbank-unrelated-large-expense', OWN_CARD_AMOUNT * 100);
            yield* archiveAccount(archivedCard.id);

            yield* expectRepairedFromCounterpart(archivedCard, income);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not mark a much larger deleted expense as superseded', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard } = yield* seedLiveIncomeAndArchivedCard;

            const unrelatedExpense = yield* seedUnrelatedExpense(
                archivedCard.id,
                'privatbank-unrelated-deleted-expense',
                OWN_CARD_AMOUNT * 100
            );

            yield* softDeleteTransaction(unrelatedExpense.id);
            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(1);
            expect(yield* testQueryService.findTransactionById(unrelatedExpense.id)).toBeDefined();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the archived counterpart balance at 0 after the repair leaves a live transfer leg on it', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const accountBalanceRepository = yield* AccountBalanceRepository;
            const { archivedCard } = yield* seedArchivedOwnCardScenario();

            yield* unpairedOwnCardTransferRepairService.repair();

            const archivedBalanceRow = (yield* accountBalanceRepository.getArchivedAccountBalance(archivedCard.id)).at(0);

            expect(archivedBalanceRow?.balance).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([true, false])('excludes external accounts on either side (counterpart: %s)', externalCounterpart =>
        Effect.gen(function* () {
            const { archivedCard, liveCard } = yield* seedArchivedOwnCardScenario();

            yield* testDb
                .update(AccountEntityTable)
                .set({ isExternal: true })
                .where(eq(AccountEntityTable.id, externalCounterpart ? archivedCard.id : liveCard.id));

            yield* expectNothingLeftToRepair();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([TransactionUpdatedByEnum.USER, TransactionUpdatedByEnum.RULE])(
        'preserves an edited own-card income through two repair runs (%s)',
        updatedBy =>
            Effect.gen(function* () {
                const { income } = yield* seedArchivedOwnCardScenario();

                yield* testDb.update(TransactionEntityTable).set({ updatedBy }).where(eq(TransactionEntityTable.id, income.id));
                const before = yield* testQueryService.findTransactionById(income.id);

                yield* expectNothingLeftToRepair();
                yield* expectNothingLeftToRepair();
                expect(yield* testQueryService.findTransactionById(income.id)).toEqual(before);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('repairs pre- and post-archive incomes from the same tracked card as transfers', () =>
        Effect.gen(function* () {
            const repairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard, income, liveCard } = yield* seedArchivedOwnCardScenario();
            const laterIncome = yield* seed.bankPairIncome(
                { externalId: 'later-own-card-income', operatedAt: new Date('2026-03-06T09:15:00.000Z') },
                { accountId: liveCard.id, amount: OWN_CARD_AMOUNT }
            );

            yield* seed.updateTransaction(laterIncome.id, {
                title: OWN_CARD_INCOME_TITLE,
                externalSource: ExternalSourceEnum.PRIVATBANK
            });
            yield* archiveAccount(archivedCard.id, new Date('2026-03-05T09:15:00.000Z'));

            expect(yield* repairService.countCandidates()).toBe(2);
            expect(yield* repairService.repair()).toBe(2);
            for (const transactionId of [income.id, laterIncome.id]) {
                expect(yield* testQueryService.findTransactionById(transactionId)).toMatchObject({
                    type: TransactionTypeEnum.TRANSFER,
                    fromAccountId: archivedCard.id,
                    toAccountId: liveCard.id
                });
            }
            yield* expectNothingLeftToRepair();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('preserves a user-converted transfer after the counterpart archive through two repair runs', () =>
        Effect.gen(function* () {
            const transactionTransferService = yield* TransactionTransferService;
            const accountBalanceRepository = yield* AccountBalanceRepository;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const income = yield* seedOwnCardIncome(liveCard.id);
            const liveBalanceBefore = (yield* accountBalanceRepository.getLedgerBalances([liveCard.id])).get(liveCard.id);

            yield* transactionTransferService.convertIncomeToTransfer({
                id: income.id,
                accountId: archivedCard.id,
                customExchangeRate: 1,
                feeEntries: []
            });
            yield* archiveAccount(archivedCard.id, ARCHIVED_BEFORE_INCOME_AT);

            yield* testDb
                .update(TransactionEntityTable)
                .set({ updatedBy: TransactionUpdatedByEnum.USER })
                .where(eq(TransactionEntityTable.id, income.id));
            yield* expectNothingLeftToRepair();

            const healed = yield* testQueryService.findTransactionById(income.id);

            expect(healed.type).toBe(TransactionTypeEnum.TRANSFER);
            expect(healed.fromAccountId).toBe(archivedCard.id);
            expect(healed.toAccountId).toBe(liveCard.id);
            expect((yield* accountBalanceRepository.getLedgerBalances([liveCard.id])).get(liveCard.id)).toBe(liveBalanceBefore);
            yield* expectNothingLeftToRepair();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips an own-card income whose card mask also belongs to a live account', () =>
        Effect.gen(function* () {
            yield* seedArchivedOwnCardScenario();
            yield* seedPrivatbankCard('4321');

            yield* expectNothingLeftToRepair();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('restores the archived card on a statement import without duplicating the repaired transfer leg', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const accountBalanceRepository = yield* AccountBalanceRepository;
            const { archivedCard } = yield* seedArchivedOwnCardScenario();
            const savings = yield* seed.account({ title: 'Savings' });
            const savingsTransfer = yield* seed.bankPairExpense(
                { externalId: 'privatbank-savings-transfer', operatedAt: ARCHIVED_BEFORE_INCOME_AT },
                { accountId: archivedCard.id, amount: OWN_CARD_FEE_AMOUNT }
            );
            const statement = buildOwnCardStatementClient([
                buildOwnCardRow(archivedCard.externalId ?? '', -convertFromMicroUnits(OWN_CARD_AMOUNT), OWN_CARD_EXPENSE_TITLE)
            ]);

            yield* testDb.update(AccountEntityTable).set({ deletedAt: null }).where(eq(AccountEntityTable.id, archivedCard.id));
            yield* (yield* TransactionTransferService).convertExpenseToTransfer({
                id: savingsTransfer.id,
                accountId: savings.id,
                customExchangeRate: 1,
                feeEntries: []
            });
            yield* (yield* AccountArchiveService).archiveById(archivedCard.id);
            yield* unpairedOwnCardTransferRepairService.repair();
            yield* (yield* makeOwnCardStatementService(statement)).executeImportForSelectedAccounts('statement.xlsx', [
                archivedCard.externalId ?? ''
            ]);

            yield* expectArchivedCardRestoredWithTransferOnly(archivedCard, OWN_CARD_FEE_AMOUNT);
            expect(yield* fetchCachedBalanceAmount(savings.id)).toBe(
                (yield* accountBalanceRepository.getLedgerBalances([savings.id])).get(savings.id)
            );
            expect(yield* fetchCachedBalanceAmount(savings.id)).toBe(OWN_CARD_FEE_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('folds a live duplicate of an archived card into it through the sync repairs', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const syncRepairService = yield* SyncRepairService;
            const accountArchiveService = yield* AccountArchiveService;
            const { archivedCard } = yield* seedArchivedOwnCardScenario();
            const archivedPurchase = yield* seed.bankPairExpense(
                { externalId: 'privatbank-shared-purchase', operatedAt: ARCHIVED_BEFORE_INCOME_AT },
                { accountId: archivedCard.id, amount: OWN_CARD_FEE_AMOUNT }
            );

            yield* seed.updateTransaction(archivedPurchase.id, { externalSource: ExternalSourceEnum.PRIVATBANK });
            yield* testDb.update(AccountEntityTable).set({ deletedAt: null }).where(eq(AccountEntityTable.id, archivedCard.id));
            yield* accountArchiveService.archiveById(archivedCard.id);
            yield* unpairedOwnCardTransferRepairService.repair();

            const duplicateCard = yield* seedPrivatbankCard('4321');
            const duplicatePurchase = yield* seed.bankPairExpense(
                { externalId: 'privatbank-shared-purchase', operatedAt: ARCHIVED_BEFORE_INCOME_AT },
                { accountId: duplicateCard.id, amount: OWN_CARD_FEE_AMOUNT }
            );

            yield* seed.updateTransaction(duplicatePurchase.id, { externalSource: ExternalSourceEnum.PRIVATBANK });
            yield* seedOwnCardCounterpartExpense(duplicateCard.id);

            expect((yield* syncRepairService.previewDuplicates()).duplicateTransactionCount).toBeGreaterThan(0);
            yield* syncRepairService.removeDuplicates();

            const cardAccounts = yield* (yield* AccountRepository).findByExternalIds([archivedCard.externalId ?? '']);

            expect(cardAccounts.map(account => account.id)).toEqual([archivedCard.id]);
            expect((yield* fetchLiveExpensesFromAccount(archivedCard.id)).map(transaction => transaction.externalId)).toEqual([
                'privatbank-shared-purchase'
            ]);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT - OWN_CARD_FEE_AMOUNT);
            expect((yield* syncRepairService.previewDuplicates()).duplicateTransactionCount).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        {
            name: 'drops restored copies of a repaired transfer titled with the counterpart earlier card number',
            offsetMs: 0,
            keptExpenseCount: 0
        },
        { name: 'keeps a restored own-card row an hour away from the repaired transfer', offsetMs: 3_600_000, keptExpenseCount: 1 }
    ])('$name', ({ keptExpenseCount, offsetMs }) =>
        Effect.gen(function* () {
            const syncRepairService = yield* SyncRepairService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');

            yield* testDb.insert(AccountExternalIdEntityTable).values({ accountId: liveCard.id, externalId: '5168 **** **** 8522' });
            yield* Effect.forEach(['privatbank-old-id', 'privatbank-new-id'], externalId =>
                Effect.gen(function* () {
                    const expense = yield* seed.bankPairExpense(
                        { externalId, operatedAt: new Date(OWN_CARD_OPERATED_AT.getTime() + offsetMs) },
                        { accountId: archivedCard.id, amount: OWN_CARD_AMOUNT }
                    );

                    yield* seed.updateTransaction(expense.id, {
                        externalSource: ExternalSourceEnum.PRIVATBANK,
                        title: 'На мою картку *8522'
                    });
                })
            );
            yield* (yield* AccountArchiveService).archiveById(archivedCard.id);
            const income = yield* seedOwnCardIncome(liveCard.id);
            yield* (yield* TransactionTransferService).convertIncomeToTransfer({
                id: income.id,
                accountId: archivedCard.id,
                customExchangeRate: 1,
                feeEntries: []
            });
            yield* seedPrivatbankCard('4321');
            yield* syncRepairService.removeDuplicates();

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(keptExpenseCount);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT * (keptExpenseCount + 1));
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(OWN_CARD_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('drops the copy of a converted expense that a duplicate card holds under a newer bank ID', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const converted = yield* seedOwnCardCounterpartExpense(archivedCard.id);
            yield* (yield* TransactionTransferService).convertExpenseToTransfer({
                id: converted.id,
                accountId: liveCard.id,
                customExchangeRate: 1,
                feeEntries: []
            });
            yield* (yield* AccountArchiveService).archiveById(archivedCard.id);
            yield* seedOwnCardCounterpartExpense((yield* seedPrivatbankCard('4321')).id, 'privatbank-new-id');
            yield* (yield* SyncRepairService).removeDuplicates();

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(0);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('imports a purchase that sits near a repaired transfer leg without own-card evidence', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard } = yield* seedArchivedOwnCardScenario();
            const statement = buildOwnCardStatementClient([
                buildOwnCardRow(archivedCard.externalId ?? '', -convertFromMicroUnits(OWN_CARD_AMOUNT - OWN_CARD_FEE_AMOUNT), 'Amazon')
            ]);

            yield* unpairedOwnCardTransferRepairService.repair();
            yield* (yield* makeOwnCardStatementService(statement)).executeImportForSelectedAccounts('statement.xlsx', [
                archivedCard.externalId ?? ''
            ]);

            expect((yield* fetchLiveExpensesFromAccount(archivedCard.id)).map(transaction => transaction.title)).toEqual(['Amazon']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([false, true])('skips only the own-card row that matches the repaired leg (reversed: %s)', isReversed =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard } = yield* seedArchivedOwnCardScenario();
            const card = archivedCard.externalId ?? '';
            const smallerTransfer = buildOwnCardRow(
                card,
                -convertFromMicroUnits(OWN_CARD_AMOUNT - NEAR_LEG_AMOUNT_GAP),
                OWN_CARD_EXPENSE_TITLE
            );
            const matchingTransfer = buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT), OWN_CARD_EXPENSE_TITLE);
            const rows = isReversed ? [matchingTransfer, smallerTransfer] : [smallerTransfer, matchingTransfer];

            yield* unpairedOwnCardTransferRepairService.repair();
            yield* (yield* makeOwnCardStatementService(buildOwnCardStatementClient(rows))).executeImportForSelectedAccounts(
                'statement.xlsx',
                [card]
            );

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(1);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT - (OWN_CARD_AMOUNT - NEAR_LEG_AMOUNT_GAP));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('imports a separate own-card row far larger than the repaired leg', () =>
        Effect.gen(function* () {
            const { archivedCard } = yield* repairThenImportArchivedCardRows(card => [
                buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT * 10), OWN_CARD_EXPENSE_TITLE)
            ]);

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('imports a separate own-card row smaller than the repaired leg', () =>
        Effect.gen(function* () {
            const { archivedCard } = yield* repairThenImportArchivedCardRows(card => [
                buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT / 10), OWN_CARD_EXPENSE_TITLE)
            ]);

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lets an already imported row keep its leg so a new own-card row is imported', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard } = yield* seedArchivedOwnCardScenario();
            const card = archivedCard.externalId ?? '';
            const knownRow = {
                ...buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT), OWN_CARD_EXPENSE_TITLE),
                operationAmount: convertFromMicroUnits(OWN_CARD_AMOUNT)
            };
            const newRow = buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT), OWN_CARD_EXPENSE_TITLE);

            yield* unpairedOwnCardTransferRepairService.repair();
            const knownExpense = yield* seed.bankPairExpense(
                { externalId: privatbankTransactionMapper(knownRow).id, operatedAt: OWN_CARD_OPERATED_AT },
                { accountId: archivedCard.id, amount: OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT }
            );
            yield* seed.updateTransaction(knownExpense.id, {
                externalSource: ExternalSourceEnum.PRIVATBANK,
                title: OWN_CARD_EXPENSE_TITLE
            });
            yield* importCardRows(card, [knownRow, newRow]);

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(2);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT * 3 - OWN_CARD_FEE_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a skipped row on its leg so a later own-card row is imported and the skipped row stays out', () =>
        Effect.gen(function* () {
            const claimingRow = (card: string) => buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT), OWN_CARD_EXPENSE_TITLE);
            const { archivedCard, card } = yield* repairThenImportArchivedCardRows(currentCard => [claimingRow(currentCard)]);
            const laterRow = buildOwnCardRow(
                card,
                -convertFromMicroUnits(OWN_CARD_AMOUNT),
                OWN_CARD_EXPENSE_TITLE,
                new Date(OWN_CARD_OPERATED_AT.getTime() + 3_600_000)
            );

            yield* importCardRows(card, [laterRow]);
            yield* importCardRows(card, [claimingRow(card), laterRow]);

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(1);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT * 2);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('imports a separate ₴10 incoming own-card row beside a ₴100 repaired leg', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const outgoing = yield* seed.bankPairExpense(
                { externalId: 'privatbank-own-card-outgoing', operatedAt: OWN_CARD_OPERATED_AT },
                { accountId: liveCard.id, amount: SMALL_LEG_AMOUNT }
            );
            const card = archivedCard.externalId ?? '';

            yield* seed.updateTransaction(outgoing.id, { externalSource: ExternalSourceEnum.PRIVATBANK, title: 'На мою картку *4321' });
            yield* archiveAccount(archivedCard.id);
            yield* unpairedOwnCardTransferRepairService.repair();
            yield* importCardRows(card, [buildOwnCardRow(card, convertFromMicroUnits(SMALL_LEG_AMOUNT / 10), 'Зі своєї картки *1234')]);

            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(SMALL_LEG_AMOUNT + SMALL_LEG_AMOUNT / 10);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips a sender row whose operation amount equals the leg while its card amount carries the fee', () =>
        Effect.gen(function* () {
            const { archivedCard } = yield* repairThenImportArchivedCardRows(card => [
                {
                    ...buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT), OWN_CARD_EXPENSE_TITLE),
                    operationAmount: convertFromMicroUnits(OWN_CARD_AMOUNT)
                }
            ]);

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lets a persisted leg claim win over a closer unclaimed leg', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard, liveCard } = yield* seedArchivedOwnCardScenario();
            const card = archivedCard.externalId ?? '';
            const atOffset = (minutes: number) => new Date(OWN_CARD_OPERATED_AT.getTime() + minutes * 60_000);
            const claimedIncome = yield* seed.bankPairIncome(
                { externalId: 'privatbank-claimed-income', operatedAt: atOffset(180) },
                { accountId: liveCard.id, amount: OWN_CARD_AMOUNT }
            );
            const claimingRow = buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT), OWN_CARD_EXPENSE_TITLE, atOffset(5));
            const realCounterpart = buildOwnCardRow(card, -convertFromMicroUnits(OWN_CARD_AMOUNT), OWN_CARD_EXPENSE_TITLE, atOffset(60));

            yield* seed.updateTransaction(claimedIncome.id, {
                externalSource: ExternalSourceEnum.PRIVATBANK,
                title: OWN_CARD_INCOME_TITLE
            });
            yield* unpairedOwnCardTransferRepairService.repair();
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ externalId: privatbankTransactionMapper(claimingRow).id })
                .where(
                    and(
                        eq(TransactionEntryEntityTable.transactionId, claimedIncome.id),
                        eq(TransactionEntryEntityTable.accountId, archivedCard.id)
                    )
                );
            yield* importCardRows(card, [claimingRow, realCounterpart]);

            expect(yield* fetchLiveExpensesFromAccount(archivedCard.id)).toHaveLength(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an archived expense in another currency and still converts the own-card income', () =>
        Effect.gen(function* () {
            const otherInstrumentId = yield* findOtherInstrumentId;

            expect(otherInstrumentId).toBeDefined();

            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321', otherInstrumentId);
            const income = yield* seedOwnCardIncome(liveCard.id);
            const archivedAt = new Date();
            const grocery = yield* seedArchivedExpense(
                archivedCard.id,
                'privatbank-grocery',
                OWN_CARD_AMOUNT,
                OWN_CARD_OPERATED_AT,
                OWN_CARD_EXPENSE_TITLE,
                archivedAt
            );

            yield* expectIncomeConvertedAndExpenseKept(archivedCard, income, grocery, archivedAt);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an archived same-currency expense that carries no own-card transfer evidence', () =>
        Effect.gen(function* () {
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;
            const archivedAt = new Date();
            const grocery = yield* seedArchivedExpense(
                archivedCard.id,
                'privatbank-grocery',
                OWN_CARD_AMOUNT,
                OWN_CARD_OPERATED_AT,
                'Grocery',
                archivedAt
            );

            yield* expectIncomeConvertedAndExpenseKept(archivedCard, income, grocery, archivedAt);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([false, true])('keeps the sender fee when the archived leg carries it (explicit fee entry: %s)', hasFeeEntry =>
        Effect.gen(function* () {
            const accountArchiveService = yield* AccountArchiveService;
            const { archivedCard, income, liveCard } = yield* seedArchivedOwnCardScenarioWithoutArchiving();
            const expense = yield* seedArchivedExpense(
                archivedCard.id,
                'privatbank-own-card-expense-fee',
                hasFeeEntry ? OWN_CARD_AMOUNT : OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT
            );

            if (hasFeeEntry) {
                yield* seedFeeEntry(expense.id, archivedCard.id, OWN_CARD_FEE_AMOUNT);
            }
            yield* archiveAccount(archivedCard.id);

            yield* expectIncomeRepairedSupersedingExpense(income, expense);

            yield* accountArchiveService.restoreById(archivedCard.id);

            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-(OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT));
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(OWN_CARD_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('credits the archived card with its own leg when the live sender expense carries the fee', () =>
        Effect.gen(function* () {
            const { archivedCard, incoming, liveCard, outgoing } = yield* seedLiveOutgoingAndArchivedIncoming(
                OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT,
                OWN_CARD_AMOUNT
            );

            yield* repairOnceAndRestoreArchivedCard(archivedCard);

            expect(yield* testQueryService.findTransactionById(incoming.id)).toBeUndefined();
            expect((yield* testQueryService.findTransactionById(outgoing.id)).type).toBe(TransactionTypeEnum.TRANSFER);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(OWN_CARD_AMOUNT);
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(-(OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('repairs an own-card income despite an unrelated live same-amount expense on the archived card', () =>
        Effect.gen(function* () {
            const { archivedCard, income } = yield* seedLiveIncomeAndArchivedCard;

            yield* seedUnrelatedExpense(archivedCard.id, 'privatbank-supermarket', OWN_CARD_AMOUNT, OWN_CARD_OPERATED_AT, 'Supermarket');
            yield* archiveAccount(archivedCard.id);

            yield* expectRepairedFromCounterpart(archivedCard, income);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps every fee entry on its own side when both own-card legs carry a fee (income direction)', () =>
        Effect.gen(function* () {
            const archivedAt = new Date();
            const { archivedCard, expense, income, liveCard } = yield* seedLiveIncomeAndArchivedOutgoing(
                OWN_CARD_AMOUNT,
                OWN_CARD_AMOUNT,
                archivedAt
            );

            yield* seedFeeEntry(income.id, liveCard.id, OWN_CARD_FEE_AMOUNT, null);
            yield* seedFeeEntry(expense.id, archivedCard.id, OWN_CARD_FEE_AMOUNT * 2, archivedAt);
            yield* repairOnceAndRestoreArchivedCard(archivedCard);

            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-(OWN_CARD_AMOUNT + OWN_CARD_FEE_AMOUNT * 2));
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(OWN_CARD_AMOUNT - OWN_CARD_FEE_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the archived income fee entry on the archived card (expense direction)', () =>
        Effect.gen(function* () {
            const archivedAt = new Date();
            const { archivedCard, incoming, liveCard, outgoing } = yield* seedLiveOutgoingAndArchivedIncoming(
                OWN_CARD_AMOUNT,
                OWN_CARD_AMOUNT,
                archivedAt
            );

            yield* seedFeeEntry(incoming.id, archivedCard.id, OWN_CARD_FEE_AMOUNT, archivedAt);
            yield* repairOnceAndRestoreArchivedCard(archivedCard);

            expect((yield* testQueryService.findTransactionById(outgoing.id)).type).toBe(TransactionTypeEnum.TRANSFER);
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(OWN_CARD_AMOUNT - OWN_CARD_FEE_AMOUNT);
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(-OWN_CARD_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a much smaller archived income and converts a small own-card expense 1:1', () =>
        Effect.gen(function* () {
            const { archivedCard, incoming, outgoing } = yield* seedLiveOutgoingAndArchivedIncoming(
                SMALL_LEG_AMOUNT,
                SMALL_LEG_AMOUNT / 10
            );

            yield* repairOnceAndRestoreArchivedCard(archivedCard);

            expect((yield* testQueryService.findTransactionById(outgoing.id)).type).toBe(TransactionTypeEnum.TRANSFER);
            expect(yield* testQueryService.findTransactionById(incoming.id)).toBeDefined();
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(SMALL_LEG_AMOUNT + SMALL_LEG_AMOUNT / 10);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a much larger archived expense and fabricates no fee for a small own-card income', () =>
        Effect.gen(function* () {
            const { archivedCard, expense, liveCard } = yield* seedLiveIncomeAndArchivedOutgoing(
                SMALL_LEG_AMOUNT / 10,
                SMALL_LEG_AMOUNT * 5
            );

            yield* repairOnceAndRestoreArchivedCard(archivedCard);

            expect(yield* testQueryService.findTransactionById(expense.id)).toBeDefined();
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-SMALL_LEG_AMOUNT * 5 - SMALL_LEG_AMOUNT / 10);
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(SMALL_LEG_AMOUNT / 10);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lets two own-card incomes consume two distinct archived counterparts', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const accountArchiveService = yield* AccountArchiveService;
            const { archivedCard, liveCard } = yield* seedArchivedOwnCardScenarioWithoutArchiving();
            const { firstExpense, secondExpense } = yield* seedSecondOwnCardIncomeAndArchivedExpenses(liveCard.id, archivedCard.id);

            yield* archiveAccount(archivedCard.id);

            expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(2);
            expect(yield* testQueryService.findTransactionById(firstExpense.id)).toBeUndefined();
            expect(yield* testQueryService.findTransactionById(secondExpense.id)).toBeUndefined();

            yield* accountArchiveService.restoreById(archivedCard.id);

            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT * 2);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('gives each own-card income its exact archived counterpart before a closer fee-band one', () =>
        Effect.gen(function* () {
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const feeBandAmount = SMALL_LEG_AMOUNT + SMALL_LEG_AMOUNT / 25;
            const exactExpense = yield* seedArchivedExpense(archivedCard.id, 'privatbank-exact-expense', SMALL_LEG_AMOUNT);
            const feeBandExpense = yield* seedArchivedExpense(archivedCard.id, 'privatbank-fee-band-expense', feeBandAmount, atOffset(2));

            yield* archiveAccount(archivedCard.id);
            yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, atOffset(2), 'privatbank-exact-income', SMALL_LEG_AMOUNT);
            yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, atOffset(4), 'privatbank-fee-band-income', feeBandAmount);

            yield* repairOnceAndRestoreArchivedCard(archivedCard, 2);

            expect(yield* testQueryService.findTransactionById(exactExpense.id)).toBeUndefined();
            expect(yield* testQueryService.findTransactionById(feeBandExpense.id)).toBeUndefined();
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-SMALL_LEG_AMOUNT - feeBandAmount);
            expect(yield* fetchAccountBalance(liveCard.id)).toBe(SMALL_LEG_AMOUNT + feeBandAmount);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reroutes an earlier own-card income so a later one keeps its only fitting counterpart', () =>
        Effect.gen(function* () {
            const hryvnia = SMALL_LEG_AMOUNT / 100;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const widerExpense = yield* seedArchivedExpense(archivedCard.id, 'privatbank-wider-expense', 102 * hryvnia);
            const onlyFitExpense = yield* seedArchivedExpense(archivedCard.id, 'privatbank-only-fit-expense', 101 * hryvnia, atOffset(60));

            yield* archiveAccount(archivedCard.id);
            yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, OWN_CARD_OPERATED_AT, 'privatbank-closer-income', 100 * hryvnia);
            yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, atOffset(10), 'privatbank-only-fit-income', 101.5 * hryvnia);
            yield* repairOnceAndRestoreArchivedCard(archivedCard, 2);

            expect(yield* testQueryService.findTransactionById(widerExpense.id)).toBeUndefined();
            expect(yield* testQueryService.findTransactionById(onlyFitExpense.id)).toBeUndefined();
            expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-203 * hryvnia);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an earlier income on its exact counterpart when a later income has a free fee-band one', () =>
        Effect.gen(function* () {
            const hryvnia = SMALL_LEG_AMOUNT / 100;
            const liveCard = yield* seedPrivatbankCard('1234');
            const archivedCard = yield* seedPrivatbankCard('4321');
            const heldExactExpense = yield* seedArchivedExpense(
                archivedCard.id,
                'privatbank-held-exact-expense',
                100 * hryvnia,
                atOffset(5)
            );
            const freeFeeBandExpense = yield* seedArchivedExpense(
                archivedCard.id,
                'privatbank-free-fee-band-expense',
                99.5 * hryvnia,
                atOffset(200)
            );
            const widerExpense = yield* seedArchivedExpense(archivedCard.id, 'privatbank-unrelated-expense', 101 * hryvnia, atOffset(300));

            yield* archiveAccount(archivedCard.id);
            yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, atOffset(-100), 'privatbank-held-exact-income', 100 * hryvnia);
            yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, atOffset(6), 'privatbank-later-income', 99 * hryvnia);
            yield* repairOnceAndRestoreArchivedCard(archivedCard, 2);

            expect(yield* testQueryService.findTransactionById(widerExpense.id)).toBeDefined();
            expect(yield* testQueryService.findTransactionById(heldExactExpense.id)).toBeUndefined();
            expect(yield* testQueryService.findTransactionById(freeFeeBandExpense.id)).toBeUndefined();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([0, 2])(
        'synthesizes the sender leg in the same run once another own-card income consumed the only counterpart (offset: %ss)',
        expenseOffset =>
            Effect.gen(function* () {
                const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
                const accountArchiveService = yield* AccountArchiveService;
                const { archivedCard, income, liveCard } = yield* seedArchivedOwnCardScenarioWithoutArchiving();
                const expense = yield* seedArchivedExpense(
                    archivedCard.id,
                    'privatbank-shared-expense',
                    OWN_CARD_AMOUNT,
                    atOffset(expenseOffset)
                );
                const laterIncome = yield* seedOwnCardIncome(liveCard.id, OWN_CARD_INCOME_TITLE, atOffset(2), 'privatbank-later-income');

                yield* archiveAccount(archivedCard.id);

                expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(2);
                expect(yield* unpairedOwnCardTransferRepairService.repair()).toBe(2);
                yield* expectNothingLeftToRepair();

                expect(yield* testQueryService.findTransactionById(expense.id)).toBeUndefined();
                expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.TRANSFER);
                expect((yield* testQueryService.findTransactionById(laterIncome.id)).type).toBe(TransactionTypeEnum.TRANSFER);

                yield* accountArchiveService.restoreById(archivedCard.id);

                expect(yield* fetchAccountBalance(archivedCard.id)).toBe(-OWN_CARD_AMOUNT * 2);
                expect(yield* fetchAccountBalance(liveCard.id)).toBe(OWN_CARD_AMOUNT * 2);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves the income and the archived counterpart untouched when deleting the counterpart fails', () =>
        Effect.gen(function* () {
            const unpairedOwnCardTransferRepairService = yield* UnpairedOwnCardTransferRepairService;
            const { archivedCard, income } = yield* seedArchivedOwnCardScenarioWithoutArchiving();
            const expense = yield* seedArchivedExpense(archivedCard.id, 'privatbank-own-card-expense-locked', OWN_CARD_AMOUNT);

            yield* archiveAccount(archivedCard.id);
            yield* testDb.run(
                sql.raw(
                    "CREATE TRIGGER fail_counterpart_delete BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT, 'delete failed'); END"
                )
            );

            yield* unpairedOwnCardTransferRepairService.repair().pipe(Effect.sandbox, Effect.flip);
            yield* testDb.run(sql.raw('DROP TRIGGER fail_counterpart_delete'));

            expect((yield* testQueryService.findTransactionById(income.id)).type).toBe(TransactionTypeEnum.INCOME);
            expect(yield* testQueryService.findTransactionById(expense.id)).toBeDefined();
            expect(yield* unpairedOwnCardTransferRepairService.countCandidates()).toBe(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches the own-card title against the counterpart card or one of its earlier card numbers', () =>
        Effect.sync(() => {
            const title = 'На мою картку *1234';
            const hasEvidence = (counterpartExternalId: string, counterpartIban: string | null, counterpartAliasExternalIds: string[]) =>
                isPrivatbankOwnCardTransferTitle(title, { counterpartAliasExternalIds, counterpartExternalId, counterpartIban });

            expect(hasEvidence('', null, [])).toBe(false);
            expect(hasEvidence('', 'UA00PRIVATBANK1234', [])).toBe(true);
            expect(hasEvidence('4000 **** **** 9999', null, [])).toBe(false);
            expect(hasEvidence('4000 **** **** 9999', null, ['5168 **** **** 1234'])).toBe(true);
            expect(hasEvidence('4000 **** **** 9999', null, [''])).toBe(false);
        })
    );
});
