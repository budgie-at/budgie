import { ConsolidationCandidateRepository, ConsolidationRepairExecutorService } from '@budgie/consolidation';
import {
    AccountEntityTable,
    AccountTypeEnum,
    ExternalSourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    PRECISION,
    RuleActionTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionTagsRepository,
    TransactionTypeEnum,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import {
    AccountBalanceIncrementalService,
    buildTransferEntries,
    TransactionImportService,
    TransactionService,
    TransactionTransferService,
    TransferConsolidationService
} from '@budgie/ledger';
import { RuleEngineService } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { fetchAccountBalance, seed, seedBankPair, testDb, TestLayer, testQueryService } from '../../harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

const AMOUNT = 10 * PRECISION;
const OPERATED_AT = new Date('2026-05-20T10:00:00Z');
const MINUTE = 60_000;
const MANUAL_IBAN = 'UA903052990000026001234567890';

const consolidate = Effect.gen(function* () {
    yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);
    const transferConsolidationService = yield* TransferConsolidationService;
    yield* transferConsolidationService.consolidate(null);
    yield* transferConsolidationService.consolidate(null);
});

const convertByHand = Effect.fnUntraced(function* (id: number, accountId: number) {
    const { type } = yield* testQueryService.findTransactionById(id);
    const transactionTransferService = yield* TransactionTransferService;
    const params = { id, accountId, customExchangeRate: 0, feeEntries: [] };

    yield* type === TransactionTypeEnum.INCOME
        ? transactionTransferService.convertIncomeToTransfer(params)
        : transactionTransferService.convertExpenseToTransfer(params);
});

const convertByRule = Effect.fnUntraced(function* (_id: number, accountId: number) {
    const rule = yield* seedTitleRule('own card', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, categoryId: null, accountId });

    yield* (yield* RuleEngineService).applyRuleToMatchingTransactions(rule.id);
});

const tagByRule = Effect.gen(function* () {
    const tag = yield* seed.tag('Own transfers');
    const rule = yield* seedTitleRule('own card', { type: RuleActionTypeEnum.ADD_TAG, categoryId: null, tagId: tag.id, accountId: null });

    yield* (yield* RuleEngineService).applyRuleToMatchingTransactions(rule.id);
});

const CONVERSIONS = [
    { name: 'by hand', card: '', toIban: null, convert: convertByHand },
    { name: 'by a rule', card: '', toIban: null, convert: convertByRule },
    { name: 'by the own-card repair', card: ' *1234', toIban: null, convert: () => consolidate },
    { name: 'by the household match', card: '', toIban: MANUAL_IBAN, convert: () => consolidate }
];

const makeBankRow =
    (accountId: number, mccCategoryId: number) =>
    (
        type: 'expense' | 'income',
        externalId: string | null,
        minutes: number,
        details: { readonly title?: string; readonly toIban?: string | null }
    ) =>
        Effect.gen(function* () {
            const row = yield* seedBankPair[type](
                { externalId, operatedAt: new Date(OPERATED_AT.getTime() + minutes * MINUTE) },
                { accountId, amount: AMOUNT, mccCategoryId, toIban: details.toIban ?? null }
            );
            yield* seed.updateTransaction(row.id, { title: details.title ?? 'Payment' });

            return row;
        });

const seedAccounts = Effect.gen(function* () {
    const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
    const bank = yield* seed.account({ title: 'Bank card' });
    const other = yield* seed.account({ title: 'Savings' });

    return { bank, mccCategoryId, other };
});

const seedConverted = Effect.fnUntraced(function* (type: 'expense' | 'income', conversion: (typeof CONVERSIONS)[number]) {
    const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
    const bank = yield* seed.account({ title: 'Bank card' });
    const other = yield* seed.account({
        title: `Savings${conversion.card}`,
        type: AccountTypeEnum.BANK,
        iban: conversion.toIban,
        syncZone: HOUSEHOLD_SYNC_ZONE
    });
    const converted = yield* makeBankRow(bank.id, mccCategoryId)(type, 'converted', 0, {
        title: `From own card${conversion.card}`,
        toIban: conversion.toIban
    });

    yield* conversion.convert(converted.id, other.id);
    expect((yield* testQueryService.findTransactionById(converted.id)).type).toBe(TransactionTypeEnum.TRANSFER);

    return { bank, converted, mccCategoryId, other };
});

const parentIdOf = (id: number) => Effect.map(testQueryService.findTransactionById(id), row => row.consolidationParentTransactionId);

const legIdsOf = (id: number) =>
    Effect.map(testQueryService.fetchEntriesByTransactionId(id), entries =>
        Object.fromEntries(entries.map(entry => [entry.type, entry.externalId]))
    );

const expectSecondIncomeKept = Effect.fnUntraced(function* (accountId: number, mccCategoryId: number) {
    const second = yield* makeBankRow(accountId, mccCategoryId)('income', 'second', 30, {});

    yield* consolidate;

    expect(yield* parentIdOf(second.id)).toBeNull();
    expect(yield* fetchAccountBalance(accountId)).toBe(2 * AMOUNT);

    return second;
});

const seedAbsorbedExpense = Effect.fnUntraced(function* (conversion: (typeof CONVERSIONS)[number]) {
    const seeded = yield* seedConverted('expense', conversion);
    const matching = yield* makeBankRow(seeded.other.id, seeded.mccCategoryId)('income', 'matching', 1, {});
    yield* consolidate;

    expect(isDefined(yield* parentIdOf(matching.id))).toBe(true);
    expect(yield* fetchAccountBalance(seeded.bank.id)).toBe(-AMOUNT);
    expect(yield* fetchAccountBalance(seeded.other.id)).toBe(AMOUNT);

    return { ...seeded, matching };
});

const editTransfer = Effect.fnUntraced(function* (id: number, title: string, fromAccountId: number, toAccountId: number) {
    yield* (yield* TransactionService).updateById(id, {
        title,
        tagIds: [],
        type: TransactionTypeEnum.TRANSFER,
        fromAccountId,
        toAccountId,
        entries: buildTransferEntries({ fromAccountId, toAccountId, amount: AMOUNT / PRECISION })
    });
});

describe('consolidation/converted-transfer-income', () => {
    it.effect.each(CONVERSIONS)('keeps the next real income next to an income converted $name', conversion =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedConverted('income', conversion);
            yield* expectSecondIncomeKept(bank.id, mccCategoryId);
            expect(yield* fetchAccountBalance(other.id)).toBe(-AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(CONVERSIONS)('absorbs the matching income into an expense converted $name and keeps the next one', conversion =>
        Effect.gen(function* () {
            const { mccCategoryId, other } = yield* seedAbsorbedExpense(conversion);

            yield* expectSecondIncomeKept(other.id, mccCategoryId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('absorbs only the closest of two incomes that arrived before the rule ran, also after a second run', () =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedAccounts;
            const incomeRow = makeBankRow(other.id, mccCategoryId);
            const matching = yield* incomeRow('income', 'matching', 1, {});
            const second = yield* incomeRow('income', 'second', 30, {});
            const expense = yield* makeBankRow(bank.id, mccCategoryId)('expense', 'converted', 0, { title: 'From own card' });
            yield* convertByRule(expense.id, other.id);

            yield* consolidate;

            expect([isDefined(yield* parentIdOf(matching.id)), yield* parentIdOf(second.id)]).toEqual([true, null]);
            expect(yield* fetchAccountBalance(other.id)).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps every income after the user separates one from an expense converted by a rule', () =>
        Effect.gen(function* () {
            const { converted, matching, mccCategoryId, other } = yield* seedAbsorbedExpense(CONVERSIONS[1]);
            const second = yield* expectSecondIncomeKept(other.id, mccCategoryId);

            yield* (yield* TransactionService).revertConsolidationByUser((yield* parentIdOf(matching.id)) ?? 0);
            yield* consolidate;

            expect([yield* parentIdOf(matching.id), yield* parentIdOf(second.id)]).toEqual([null, null]);
            expect(yield* legIdsOf(converted.id)).toEqual({ CREDIT: 'converted', DEBIT: null });
            expect(yield* fetchAccountBalance(other.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the income next to an expense with a blank bank ID that a rule converted', () =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedAccounts;
            const expense = yield* makeBankRow(bank.id, mccCategoryId)('expense', '', 0, { title: 'To own card' });
            yield* convertByRule(expense.id, other.id);

            yield* expectSecondIncomeKept(other.id, mccCategoryId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the next income next to an old income converted by a rule whose sending side took the ID of another bank row', () =>
        Effect.gen(function* () {
            const { bank, converted, mccCategoryId, other } = yield* seedConverted('income', CONVERSIONS[1]);
            const setLegId = (accountId: number, externalId: string | null) =>
                testDb
                    .update(TransactionEntryEntityTable)
                    .set({ externalId })
                    .where(
                        and(
                            eq(TransactionEntryEntityTable.transactionId, converted.id),
                            eq(TransactionEntryEntityTable.accountId, accountId)
                        )
                    );
            yield* setLegId(bank.id, null);
            yield* setLegId(other.id, 'claimed');

            yield* expectSecondIncomeKept(bank.id, mccCategoryId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'absorbs the income into an expense converted by hand', type: 'expense', isEdited: false, isKept: false },
        { name: 'keeps the next income next to an income converted by hand', type: 'income', isEdited: false, isKept: true },
        { name: 'keeps the income next to a converted expense the user edited', type: 'expense', isEdited: true, isKept: true }
    ] as const)('$name after a rule only adds a tag, which stays visible', ({ type, isEdited, isKept }) =>
        Effect.gen(function* () {
            const { bank, converted, mccCategoryId, other } = yield* seedConverted(type, CONVERSIONS[0]);
            const [from, to] = type === 'expense' ? [bank, other] : [other, bank];
            if (isEdited) {
                yield* editTransfer(converted.id, 'From own card, edited', from.id, to.id);
            }
            yield* tagByRule;
            expect((yield* testQueryService.findTransactionById(converted.id)).updatedBy).toBe(TransactionUpdatedByEnum.RULE);

            const next = yield* makeBankRow(to.id, mccCategoryId)('income', 'next', 1, {});
            yield* consolidate;

            expect(!isDefined(yield* parentIdOf(next.id))).toBe(isKept);
            expect(yield* fetchAccountBalance(to.id)).toBe(isKept ? 2 * AMOUNT : AMOUNT);
            const visibleTransferId = (yield* parentIdOf(converted.id)) ?? converted.id;
            expect(yield* (yield* TransactionTagsRepository).findByTransactionId(visibleTransferId)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'another card', isSendingCard: false, expected: AMOUNT },
        { name: 'the sending card', isSendingCard: true, expected: 0 }
    ])('keeps an income on $name next to an expense a rule converted to a hidden account', ({ expected, isSendingCard }) =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedConverted('expense', CONVERSIONS[1]);
            yield* testDb.update(AccountEntityTable).set({ isActive: false }).where(eq(AccountEntityTable.id, other.id));
            const card = isSendingCard ? bank : yield* seed.bankSyncAccount('Other card', ExternalSourceEnum.MONOBANK, null);
            const income = yield* makeBankRow(card.id, mccCategoryId)('income', 'unrelated', 1, {});

            yield* consolidate;

            expect(yield* parentIdOf(income.id)).toBeNull();
            expect(yield* fetchAccountBalance(card.id)).toBe(expected);
            expect(yield* fetchAccountBalance(other.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an income that became a transfer after the merge run had already matched it', () =>
        Effect.gen(function* () {
            const { mccCategoryId, other } = yield* seedConverted('expense', CONVERSIONS[1]);
            const cash = yield* seed.account({ title: 'Cash' });
            const income = yield* makeBankRow(other.id, mccCategoryId)('income', 'matching', 1, {});
            const [candidate] = yield* (yield* ConsolidationCandidateRepository).findExistingTransferIncomeDuplicateCandidates(null);
            yield* convertByHand(income.id, cash.id);

            const repairExecutor = yield* ConsolidationRepairExecutorService;

            expect(candidate.duplicateTransactionId).toBe(income.id);
            expect(yield* repairExecutor.consolidateExistingTransferIncomeDuplicate(candidate)).toBe(false);
            expect(yield* fetchAccountBalance(cash.id)).toBe(-AMOUNT);
        }).pipe(Effect.provide([ConsolidationCandidateRepository.layer, ConsolidationRepairExecutorService.layer, TestLayer]))
    );

    it.effect('keeps an income whose amount changed after the merge run had already matched it', () =>
        Effect.gen(function* () {
            const { mccCategoryId, other } = yield* seedConverted('expense', CONVERSIONS[1]);
            const income = yield* makeBankRow(other.id, mccCategoryId)('income', 'matching', 1, {});
            const [candidate] = yield* (yield* ConsolidationCandidateRepository).findExistingTransferIncomeDuplicateCandidates(null);
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ amount: 2 * AMOUNT })
                .where(eq(TransactionEntryEntityTable.transactionId, income.id));

            const repairExecutor = yield* ConsolidationRepairExecutorService;

            expect(yield* repairExecutor.consolidateExistingTransferIncomeDuplicate(candidate)).toBe(false);
            yield* consolidate;
            expect(yield* fetchAccountBalance(other.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide([ConsolidationCandidateRepository.layer, ConsolidationRepairExecutorService.layer, TestLayer]))
    );

    it.effect('keeps the income next to an imported CSV transfer that a rule only tagged', () =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedAccounts;
            const transfer = yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: OPERATED_AT,
                sourceAccountId: bank.id,
                sourceAmount: AMOUNT,
                sourceEntryExchangeRate: 1,
                targetAccountId: other.id,
                targetAmount: AMOUNT,
                title: 'To own card',
                toIban: null
            });
            yield* testDb
                .update(TransactionEntityTable)
                .set({ externalId: 'csv-row', externalSource: ExternalSourceEnum.CSV })
                .where(eq(TransactionEntityTable.id, transfer.id));
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ externalId: 'csv-row' })
                .where(eq(TransactionEntryEntityTable.transactionId, transfer.id));
            yield* tagByRule;

            yield* expectSecondIncomeKept(other.id, mccCategoryId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the income next to an expense converted by hand that carries a user stamp and its bank ID', () =>
        Effect.gen(function* () {
            const { converted, mccCategoryId, other } = yield* seedConverted('expense', CONVERSIONS[0]);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ updatedBy: TransactionUpdatedByEnum.USER })
                .where(eq(TransactionEntityTable.id, converted.id));

            yield* expectSecondIncomeKept(other.id, mccCategoryId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the next real income after the converted transfer took the same income from a CSV import', () =>
        Effect.gen(function* () {
            const { bank, converted, mccCategoryId } = yield* seedConverted('income', CONVERSIONS[0]);
            const bankRow = makeBankRow(bank.id, mccCategoryId);
            const imported = yield* bankRow('income', 'csv-row', 1, {});
            yield* seed.updateTransaction(imported.id, { externalSource: ExternalSourceEnum.CSV });
            yield* consolidate;
            expect(isDefined(yield* parentIdOf(imported.id))).toBe(true);

            const second = yield* expectSecondIncomeKept(bank.id, mccCategoryId);

            yield* (yield* TransactionService).revertConsolidationByUser((yield* parentIdOf(imported.id)) ?? 0);
            yield* consolidate;

            expect(yield* legIdsOf(converted.id)).toEqual({ CREDIT: null, DEBIT: 'converted' });
            expect(yield* parentIdOf(second.id)).toBeNull();
            expect(yield* fetchAccountBalance(bank.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the next real income after the user changes the receiving account', () =>
        Effect.gen(function* () {
            const { bank, converted, mccCategoryId, other } = yield* seedConverted('income', CONVERSIONS[0]);
            const receiver = yield* seed.account({ title: 'Other bank card' });
            yield* editTransfer(converted.id, 'Edited', other.id, receiver.id);
            expect(yield* legIdsOf(converted.id)).toEqual({ CREDIT: null, DEBIT: null });
            yield* expectSecondIncomeKept(receiver.id, mccCategoryId);
            expect(yield* fetchAccountBalance(bank.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves a converted transfer unchanged when the bank sends its income again', () =>
        Effect.gen(function* () {
            const { bank, converted, mccCategoryId, other } = yield* seedConverted('income', CONVERSIONS[0]);
            yield* seed.updateTransaction(converted.id, { title: 'My title' });
            yield* seed.feeEntry(converted.id, 'converted:fee', { accountId: bank.id, amount: PRECISION });
            const before = yield* testQueryService.fetchEntriesByTransactionId(converted.id);

            const transactionService = yield* TransactionService;
            const buildEntry = (type: TransactionEntryTypeEnum, externalId: string) => ({
                accountId: bank.id,
                amount: 11,
                type,
                externalId,
                categoryId: null,
                mccCategoryId: null,
                exchangeRate: 1,
                toIban: null
            });
            const bankRow = {
                ...converted,
                title: 'Bank title',
                amount: 11,
                tagIds: [],
                entries: [
                    buildEntry(TransactionEntryTypeEnum.DEBIT, 'converted'),
                    buildEntry(TransactionEntryTypeEnum.FEE, 'converted:fee')
                ]
            };

            yield* transactionService.bulkUpdateImported([bankRow]);
            expect(yield* transactionService.moveExternalEntryToAccount(converted.id, 'converted', other.id, true)).toBe(false);

            expect((yield* testQueryService.findTransactionById(converted.id)).title).toBe('My title');
            expect(yield* testQueryService.fetchEntriesByTransactionId(converted.id)).toEqual(before);

            yield* testDb
                .update(TransactionEntityTable)
                .set({ importFingerprint: 'older bank row' })
                .where(eq(TransactionEntityTable.id, converted.id));
            const transactionImportService = yield* TransactionImportService;
            const { transactions } = yield* transactionImportService.bulkUpsertPreparedImported(
                transactionImportService.prepareImportedInputs(
                    [
                        {
                            ...bankRow,
                            externalId: 'new-id',
                            externalIdAliases: ['converted'],
                            entries: [buildEntry(TransactionEntryTypeEnum.DEBIT, 'new-id')]
                        }
                    ],
                    new Map([['converted', converted.id]])
                )
            );

            expect(transactions.map(({ id, type }) => ({ id, type }))).toEqual([{ id: converted.id, type: TransactionTypeEnum.TRANSFER }]);
            expect(yield* testQueryService.fetchEntriesByTransactionId(converted.id)).toEqual(before);

            const copy = yield* makeBankRow(bank.id, mccCategoryId)('income', 'new-id', 0, {});
            yield* consolidate;

            expect(isDefined(yield* parentIdOf(copy.id))).toBe(true);
            expect(yield* fetchAccountBalance(bank.id)).toBe(AMOUNT - PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('absorbs the income that a merged converted expense already holds on its receiving side', () =>
        Effect.gen(function* () {
            const { converted, mccCategoryId, other } = yield* seedConverted('expense', CONVERSIONS[0]);
            const [entry] = yield* testDb
                .select()
                .from(TransactionEntryEntityTable)
                .where(
                    and(eq(TransactionEntryEntityTable.transactionId, converted.id), eq(TransactionEntryEntityTable.accountId, other.id))
                );
            yield* (yield* TransactionEntryRepository).updateById(entry.id, { externalId: 'claimed' });
            const bankRow = makeBankRow(other.id, mccCategoryId);
            const imported = yield* bankRow('income', 'csv-row', 1, {});
            yield* seed.updateTransaction(imported.id, { externalSource: ExternalSourceEnum.CSV });
            yield* consolidate;
            const claimed = yield* bankRow('income', 'claimed', 0, {});
            yield* consolidate;

            expect(isDefined(yield* parentIdOf(claimed.id))).toBe(true);
            expect(yield* fetchAccountBalance(other.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        {
            name: 'keeps the next income when both rows have a blank bank ID',
            convert: convertByHand,
            convertedId: '',
            secondId: '',
            isKept: true
        },
        {
            name: 'absorbs the next income into a converted transfer without a bank ID',
            convert: convertByHand,
            convertedId: null,
            secondId: 'second',
            isKept: false
        },
        {
            name: 'keeps the next income next to an income converted by a rule without a bank ID',
            convert: convertByRule,
            convertedId: null,
            secondId: 'second',
            isKept: true
        },
        {
            name: 'keeps a next income without a bank ID',
            convert: convertByHand,
            convertedId: 'converted',
            secondId: null,
            isKept: true
        }
    ])('$name', ({ convert, convertedId, secondId, isKept }) =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedAccounts;
            const bankRow = makeBankRow(bank.id, mccCategoryId);
            const converted = yield* bankRow('income', convertedId, 0, { title: 'From own card' });
            yield* convert(converted.id, other.id);
            const second = yield* bankRow('income', secondId, 30, {});

            yield* consolidate;

            expect(!isDefined(yield* parentIdOf(second.id))).toBe(isKept);
        }).pipe(Effect.provide(TestLayer))
    );
});
