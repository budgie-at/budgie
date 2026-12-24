import {
    AccountTypeEnum,
    ExternalSourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    PRECISION,
    RuleActionTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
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

describe('consolidation/converted-transfer-income', () => {
    it.effect.each(CONVERSIONS)('keeps the next real income next to an income converted $name', conversion =>
        Effect.gen(function* () {
            const { bank, mccCategoryId, other } = yield* seedConverted('income', conversion);
            yield* expectSecondIncomeKept(bank.id, mccCategoryId);
            expect(yield* fetchAccountBalance(other.id)).toBe(-AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(CONVERSIONS.filter(({ convert }) => convert !== convertByRule))(
        'absorbs the matching income into an expense converted $name and keeps the next one',
        conversion =>
            Effect.gen(function* () {
                const { bank, mccCategoryId, other } = yield* seedConverted('expense', conversion);
                const matching = yield* makeBankRow(other.id, mccCategoryId)('income', 'matching', 1, {});
                yield* consolidate;

                expect(isDefined(yield* parentIdOf(matching.id))).toBe(true);
                expect(yield* fetchAccountBalance(other.id)).toBe(AMOUNT);

                const second = yield* makeBankRow(other.id, mccCategoryId)('income', 'second', 30, {});
                yield* consolidate;

                expect(yield* parentIdOf(second.id)).toBeNull();
                expect(yield* fetchAccountBalance(bank.id)).toBe(-AMOUNT);
                expect(yield* fetchAccountBalance(other.id)).toBe(2 * AMOUNT);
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
            yield* (yield* TransactionService).updateById(converted.id, {
                title: 'Edited',
                tagIds: [],
                type: TransactionTypeEnum.TRANSFER,
                fromAccountId: other.id,
                toAccountId: receiver.id,
                entries: buildTransferEntries({ fromAccountId: other.id, toAccountId: receiver.id, amount: AMOUNT / PRECISION })
            });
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
            const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
            const bank = yield* seed.account({ title: 'Bank card' });
            const other = yield* seed.account({ title: 'Savings' });
            const bankRow = makeBankRow(bank.id, mccCategoryId);
            const converted = yield* bankRow('income', convertedId, 0, { title: 'From own card' });
            yield* convert(converted.id, other.id);
            const second = yield* bankRow('income', secondId, 30, {});

            yield* consolidate;

            expect(!isDefined(yield* parentIdOf(second.id))).toBe(isKept);
        }).pipe(Effect.provide(TestLayer))
    );
});
