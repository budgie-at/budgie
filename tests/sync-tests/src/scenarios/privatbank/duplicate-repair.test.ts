import {
    AccountBalanceRepository,
    ExternalSourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { PRIVATBANK_DUPLICATE_CANDIDATE_SQL, SyncRepairService } from '@budgie/sync';
import { describe, expect, it, vi } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { seed, testDb, TestLayer } from '../../harness';
import { insertOne } from '../../harness/db/insert-one';

import type { TransactionCreateEntityInterface, TransactionEntryCreateEntityInterface } from '@budgie/contracts';
import type { SyncDuplicateCandidateRowInterface } from '@budgie/sync';

const PRIVATBANK_DUPLICATE_TITLE = "Зарплата, СУПЕРМАШ. Коментар: Zarobitna plata-Za kviten' 2026";
const PRIVATBANK_DUPLICATE_AMOUNT = 1_780_860_000;
const PRIVATBANK_DUPLICATE_OPERATED_AT = new Date('2026-05-07T08:46:37.000Z');
const ONE_HOUR_EARLIER = new Date('2026-05-07T07:46:37.000Z');
const ONE_HOUR_LATER = new Date('2026-05-07T09:46:37.000Z');
const OLD_IMPORT_AT = new Date('2026-05-20T10:00:00.000Z');
const NEXT_OLD_IMPORT_AT = new Date('2026-05-31T10:00:00.000Z');
const FIRST_STABLE_ID_IMPORT_AT = new Date('2026-06-10T10:00:00.000Z');
const STABLE_ID_IMPORT_AT = new Date('2026-07-01T10:00:00.000Z');
const NEXT_STABLE_ID_IMPORT_AT = new Date('2026-08-01T10:00:00.000Z');

const ONE_HOUR_APART_CASES = [
    { imports: 'one old import', importedAt: [OLD_IMPORT_AT, OLD_IMPORT_AT], isCopy: false },
    { imports: 'two old imports', importedAt: [OLD_IMPORT_AT, NEXT_OLD_IMPORT_AT], isCopy: true },
    { imports: 'an old and a new import', importedAt: [OLD_IMPORT_AT, STABLE_ID_IMPORT_AT], isCopy: true },
    { imports: 'one new import', importedAt: [STABLE_ID_IMPORT_AT, STABLE_ID_IMPORT_AT], isCopy: false },
    { imports: 'two imports right after IDs became stable', importedAt: [FIRST_STABLE_ID_IMPORT_AT, STABLE_ID_IMPORT_AT], isCopy: false },
    { imports: 'two new imports', importedAt: [STABLE_ID_IMPORT_AT, NEXT_STABLE_ID_IMPORT_AT], isCopy: false }
] as const;

const fetchPrivatbankDuplicateTransactionIds = () =>
    Effect.gen(function* () {
        const candidates = yield* testDb.all<SyncDuplicateCandidateRowInterface>(sql.raw(PRIVATBANK_DUPLICATE_CANDIDATE_SQL));

        return candidates.map(candidate => candidate.duplicateTransactionId).sort((left, right) => left - right);
    });

const expectDuplicateTransactionIds = (duplicateTransactionIds: number[]) =>
    Effect.gen(function* () {
        expect(yield* fetchPrivatbankDuplicateTransactionIds()).toEqual(duplicateTransactionIds);
    });

const setImportedAt = (transactionId: number, importedAt: Date) =>
    testDb.run(
        sql`UPDATE transactions SET created_at = ${importedAt.getTime() / 1000} WHERE consolidation_type IS NULL AND ${transactionId} IN (id, consolidation_parent_transaction_id)`
    );

const confirmByImport = (transactionIds: readonly number[]) =>
    testDb.run(sql`UPDATE transactions SET import_fingerprint = 'confirmed-' || id WHERE id IN ${transactionIds}`);

const seedPrivatbankIncome = ({
    accountId,
    externalId,
    consolidationParentTransactionId,
    operatedAt = PRIVATBANK_DUPLICATE_OPERATED_AT
}: {
    readonly accountId: number;
    readonly externalId: string;
    readonly consolidationParentTransactionId?: number | null;
    readonly operatedAt?: Date;
}) =>
    Effect.gen(function* () {
        const transaction = yield* insertOne(TransactionEntityTable, {
            type: TransactionTypeEnum.INCOME,
            title: PRIVATBANK_DUPLICATE_TITLE,
            externalId,
            externalSource: ExternalSourceEnum.PRIVATBANK,
            operatedAt,
            exchangeRate: 1,
            fromAccountId: null,
            toAccountId: accountId,
            comment: '',
            updatedBy: null,
            consolidationParentTransactionId: consolidationParentTransactionId ?? null,
            consolidationType: null
        } satisfies TransactionCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId,
            type: TransactionEntryTypeEnum.DEBIT,
            amount: PRIVATBANK_DUPLICATE_AMOUNT,
            externalId,
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        return transaction;
    });

const seedIncomesOneHourApart = Effect.fn('seedIncomesOneHourApart')(function* () {
    const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
    const first = yield* seedPrivatbankIncome({ accountId: account.id, externalId: 'privatbank-first' });
    const second = yield* seedPrivatbankIncome({ accountId: account.id, externalId: 'privatbank-second', operatedAt: ONE_HOUR_LATER });

    return { account, first, second };
});

const seedCanonicalTransfer = (accountId: number) =>
    insertOne(TransactionEntityTable, {
        type: TransactionTypeEnum.TRANSFER,
        title: 'Canonical transfer',
        externalId: null,
        externalSource: null,
        operatedAt: PRIVATBANK_DUPLICATE_OPERATED_AT,
        exchangeRate: 1,
        fromAccountId: accountId,
        toAccountId: accountId,
        comment: '',
        updatedBy: null,
        consolidationParentTransactionId: null,
        consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR
    } satisfies TransactionCreateEntityInterface);

const seedMovedEntry = (canonicalTransactionId: number, sourceTransactionId: number, accountId: number, externalId: string) =>
    Effect.asVoid(
        insertOne(TransactionEntryEntityTable, {
            transactionId: canonicalTransactionId,
            accountId,
            type: TransactionEntryTypeEnum.DEBIT,
            amount: PRIVATBANK_DUPLICATE_AMOUNT,
            externalId,
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: sourceTransactionId
        } satisfies TransactionEntryCreateEntityInterface)
    );

const seedPrivatbankDebtPayment = (accountId: number, debtAccountId: number) =>
    Effect.gen(function* () {
        const transaction = yield* insertOne(TransactionEntityTable, {
            type: TransactionTypeEnum.DEBT,
            title: 'Єгоров І.',
            externalId: 'privatbank-debt-kept',
            externalSource: ExternalSourceEnum.PRIVATBANK,
            operatedAt: new Date('2026-05-06T12:52:02.000Z'),
            exchangeRate: 1,
            fromAccountId: accountId,
            toAccountId: debtAccountId,
            comment: '',
            updatedBy: null,
            consolidationParentTransactionId: null,
            consolidationType: null
        } satisfies TransactionCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId,
            type: TransactionEntryTypeEnum.CREDIT,
            amount: 28_000_000_000,
            externalId: 'privatbank-debt-kept',
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId: debtAccountId,
            type: TransactionEntryTypeEnum.DEBIT,
            amount: 660_533_145,
            externalId: null,
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        return transaction;
    });

const seedPrivatbankExpense = (accountId: number, mccCategoryId: number | null = null) =>
    Effect.gen(function* () {
        const transaction = yield* insertOne(TransactionEntityTable, {
            type: TransactionTypeEnum.EXPENSE,
            title: 'Єгоров І.',
            externalId: 'privatbank-debt-duplicate',
            externalSource: ExternalSourceEnum.PRIVATBANK,
            operatedAt: new Date('2026-05-06T12:52:02.000Z'),
            exchangeRate: 1,
            fromAccountId: accountId,
            toAccountId: null,
            comment: '',
            updatedBy: null,
            consolidationParentTransactionId: null,
            consolidationType: null
        } satisfies TransactionCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId,
            type: TransactionEntryTypeEnum.CREDIT,
            amount: 28_000_000_000,
            externalId: 'privatbank-debt-duplicate',
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        return transaction;
    });

const seedPrivatbankTransferWithMatchingExpenseLeg = (accountId: number, targetAccountId: number) =>
    Effect.gen(function* () {
        const transaction = yield* insertOne(TransactionEntityTable, {
            type: TransactionTypeEnum.TRANSFER,
            title: 'Єгоров І.',
            externalId: 'privatbank-transfer-same-leg',
            externalSource: ExternalSourceEnum.PRIVATBANK,
            operatedAt: new Date('2026-05-06T12:52:02.000Z'),
            exchangeRate: 1,
            fromAccountId: accountId,
            toAccountId: targetAccountId,
            comment: '',
            updatedBy: null,
            consolidationParentTransactionId: null,
            consolidationType: null
        } satisfies TransactionCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId,
            type: TransactionEntryTypeEnum.CREDIT,
            amount: 28_000_000_000,
            externalId: 'privatbank-transfer-same-leg-credit',
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId: targetAccountId,
            type: TransactionEntryTypeEnum.DEBIT,
            amount: 28_000_000_000,
            externalId: 'privatbank-transfer-same-leg-debit',
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        return transaction;
    });

const seedPrivatbankTransferSource = ({
    accountId,
    amount,
    canonicalTransactionId,
    entryType,
    externalId,
    operatedAt,
    title,
    type
}: {
    readonly accountId: number;
    readonly amount: number;
    readonly canonicalTransactionId: number;
    readonly entryType: TransactionEntryTypeEnum;
    readonly externalId: string;
    readonly operatedAt: Date;
    readonly title: string;
    readonly type: TransactionTypeEnum.EXPENSE | TransactionTypeEnum.INCOME;
}) =>
    Effect.gen(function* () {
        const transaction = yield* insertOne(TransactionEntityTable, {
            type,
            title,
            externalId,
            externalSource: ExternalSourceEnum.PRIVATBANK,
            operatedAt,
            exchangeRate: 1,
            fromAccountId: entryType === TransactionEntryTypeEnum.CREDIT ? accountId : null,
            toAccountId: entryType === TransactionEntryTypeEnum.DEBIT ? accountId : null,
            comment: '',
            updatedBy: null,
            consolidationParentTransactionId: canonicalTransactionId,
            consolidationType: null
        } satisfies TransactionCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: canonicalTransactionId,
            accountId,
            type: entryType,
            amount,
            externalId,
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: transaction.id
        } satisfies TransactionEntryCreateEntityInterface);

        return transaction;
    });

const seedPrivatbankCanonicalTransferPair = ({
    amount,
    consolidationType = TransactionConsolidationTypeEnum.TRANSFER_PAIR,
    creditAmount = amount,
    debitAmount = amount,
    fromAccountId,
    operatedAt,
    sourceExternalIdPrefix,
    title,
    toAccountId
}: {
    readonly amount: number;
    readonly consolidationType?: TransactionConsolidationTypeEnum;
    readonly creditAmount?: number;
    readonly debitAmount?: number;
    readonly fromAccountId: number;
    readonly operatedAt: Date;
    readonly sourceExternalIdPrefix: string;
    readonly title: string;
    readonly toAccountId: number;
}) =>
    Effect.gen(function* () {
        const transaction = yield* insertOne(TransactionEntityTable, {
            type: TransactionTypeEnum.TRANSFER,
            title,
            externalId: null,
            externalSource: null,
            operatedAt,
            exchangeRate: 1,
            fromAccountId,
            toAccountId,
            comment: '',
            updatedBy: null,
            consolidationParentTransactionId: null,
            consolidationType
        } satisfies TransactionCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId: fromAccountId,
            type: TransactionEntryTypeEnum.CREDIT,
            amount: creditAmount,
            externalId: null,
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        yield* insertOne(TransactionEntryEntityTable, {
            transactionId: transaction.id,
            accountId: toAccountId,
            type: TransactionEntryTypeEnum.DEBIT,
            amount: debitAmount,
            externalId: null,
            exchangeRate: 1,
            categoryId: null,
            mccCategoryId: null,
            originalTransactionId: null
        } satisfies TransactionEntryCreateEntityInterface);

        yield* seedPrivatbankTransferSource({
            accountId: fromAccountId,
            amount: creditAmount,
            canonicalTransactionId: transaction.id,
            entryType: TransactionEntryTypeEnum.CREDIT,
            externalId: `${sourceExternalIdPrefix}-expense`,
            operatedAt,
            title,
            type: TransactionTypeEnum.EXPENSE
        });

        yield* seedPrivatbankTransferSource({
            accountId: toAccountId,
            amount: debitAmount,
            canonicalTransactionId: transaction.id,
            entryType: TransactionEntryTypeEnum.DEBIT,
            externalId: `${sourceExternalIdPrefix}-income`,
            operatedAt,
            title,
            type: TransactionTypeEnum.INCOME
        });

        return transaction;
    });

describe('privatbank/duplicate-repair', () => {
    it.effect('detects visible duplicates imported with the exact same operated timestamp', () =>
        Effect.gen(function* () {
            const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
            yield* seedPrivatbankIncome({ accountId: account.id, externalId: 'privatbank-income-kept' });
            const duplicateTransaction = yield* seedPrivatbankIncome({ accountId: account.id, externalId: 'privatbank-income-duplicate' });

            yield* expectDuplicateTransactionIds([duplicateTransaction.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('detects exact duplicates when the kept source transaction has already been consolidated', () =>
        Effect.gen(function* () {
            const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
            const canonicalTransaction = yield* seedCanonicalTransfer(account.id);
            const keptTransaction = yield* seedPrivatbankIncome({
                accountId: account.id,
                externalId: 'privatbank-consolidated-kept',
                consolidationParentTransactionId: canonicalTransaction.id
            });
            const duplicateTransaction = yield* seedPrivatbankIncome({
                accountId: account.id,
                externalId: 'privatbank-consolidated-duplicate'
            });

            yield* seedMovedEntry(canonicalTransaction.id, keptTransaction.id, account.id, 'privatbank-consolidated-kept');

            yield* expectDuplicateTransactionIds([duplicateTransaction.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rebuilds balances after duplicate soft deletes leave the write transaction', () =>
        Effect.gen(function* () {
            const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
            const syncRepairService = yield* SyncRepairService;
            const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });

            yield* seedPrivatbankIncome({ accountId: account.id, externalId: 'privatbank-income-kept' });
            yield* seedPrivatbankIncome({ accountId: account.id, externalId: 'privatbank-income-duplicate' });

            const updateAllBalancesSpy = vi.spyOn(accountBalanceIncrementalService, 'updateAllBalances').mockReturnValue(Effect.void);
            yield* Effect.addFinalizer(() => Effect.sync(() => void updateAllBalancesSpy.mockRestore()));

            const result = yield* syncRepairService.removeDuplicates();

            expect(result.repairedTransactionCount).toBe(1);
            expect(updateAllBalancesSpy).toHaveBeenCalledTimes(1);
            expect(updateAllBalancesSpy).toHaveBeenCalledWith(true);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('detects a duplicate when the kept transaction was converted to a debt payment', () =>
        Effect.gen(function* () {
            const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
            const debtAccount = yield* seed.account({ title: 'Віладжіо' });
            const expenseMccCategory = yield* seed.mccCategory({ mcc: '0779' });
            yield* seedPrivatbankDebtPayment(account.id, debtAccount.id);
            const duplicateTransaction = yield* seedPrivatbankExpense(account.id, expenseMccCategory.id);

            yield* expectDuplicateTransactionIds([duplicateTransaction.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores cross-type rows outside the debt-payment conversion case', () =>
        Effect.gen(function* () {
            const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
            const targetAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-0356' });

            yield* seedPrivatbankExpense(account.id);
            yield* seedPrivatbankTransferWithMatchingExpenseLeg(account.id, targetAccount.id);

            yield* expectDuplicateTransactionIds([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('detects duplicate PrivatBank transfer-pair canonicals with a one-hour shifted timestamp', () =>
        Effect.gen(function* () {
            const fromAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
            const toAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-0356' });
            const keptTransaction = yield* seedPrivatbankCanonicalTransferPair({
                amount: 10_000_000_000,
                fromAccountId: fromAccount.id,
                operatedAt: new Date('2026-01-24T10:44:38.000Z'),
                sourceExternalIdPrefix: 'privatbank-transfer-kept',
                title: 'На свою картку *0356',
                toAccountId: toAccount.id
            });
            const duplicateTransaction = yield* seedPrivatbankCanonicalTransferPair({
                amount: 10_000_000_000,
                fromAccountId: fromAccount.id,
                operatedAt: new Date('2026-01-24T11:44:38.000Z'),
                sourceExternalIdPrefix: 'privatbank-transfer-duplicate',
                title: 'На свою картку *0356',
                toAccountId: toAccount.id
            });
            yield* setImportedAt(keptTransaction.id, OLD_IMPORT_AT);

            yield* expectDuplicateTransactionIds([duplicateTransaction.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('detects duplicate PrivatBank same-bank fee transfer canonicals', () =>
        Effect.gen(function* () {
            const fromAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-0356' });
            const toAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-5524' });
            yield* seedPrivatbankCanonicalTransferPair({
                amount: 10_000_000_000,
                consolidationType: TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER,
                creditAmount: 10_300_000_000,
                fromAccountId: fromAccount.id,
                operatedAt: new Date('2026-05-14T09:30:38.000Z'),
                sourceExternalIdPrefix: 'privatbank-fee-transfer-kept',
                title: 'На свою картку *5524',
                toAccountId: toAccount.id
            });
            const duplicateTransaction = yield* seedPrivatbankCanonicalTransferPair({
                amount: 10_000_000_000,
                consolidationType: TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER,
                creditAmount: 10_300_000_000,
                fromAccountId: fromAccount.id,
                operatedAt: new Date('2026-05-14T09:30:38.000Z'),
                sourceExternalIdPrefix: 'privatbank-fee-transfer-duplicate',
                title: 'На свою картку *5524',
                toAccountId: toAccount.id
            });

            yield* expectDuplicateTransactionIds([duplicateTransaction.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('soft-deletes the consolidation children of a removed duplicate transfer-pair canonical', () =>
        Effect.gen(function* () {
            const syncRepairService = yield* SyncRepairService;
            const fromAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
            const toAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-0356' });
            const transferPair = {
                amount: 10_000_000_000,
                fromAccountId: fromAccount.id,
                title: 'На свою картку *0356',
                toAccountId: toAccount.id
            };
            const keptTransaction = yield* seedPrivatbankCanonicalTransferPair({
                ...transferPair,
                operatedAt: new Date('2026-01-24T10:44:38.000Z'),
                sourceExternalIdPrefix: 'privatbank-transfer-kept'
            });
            yield* seedPrivatbankCanonicalTransferPair({
                ...transferPair,
                operatedAt: new Date('2026-01-24T11:44:38.000Z'),
                sourceExternalIdPrefix: 'privatbank-transfer-duplicate'
            });
            yield* setImportedAt(keptTransaction.id, OLD_IMPORT_AT);

            yield* syncRepairService.removeDuplicates();

            expect(
                yield* testDb.all(
                    sql`SELECT child.id FROM transactions child INNER JOIN transactions parent ON parent.id = child.consolidation_parent_transaction_id WHERE child.deleted_at IS NULL AND parent.deleted_at IS NOT NULL`
                )
            ).toEqual([]);
            expect(yield* testDb.all(sql`SELECT id FROM transactions WHERE deleted_at IS NULL`)).toHaveLength(3);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(ONE_HOUR_APART_CASES)(
        'repairs two equal incomes one hour apart from $imports only when they are copies: $isCopy',
        ({ importedAt, isCopy }) =>
            Effect.gen(function* () {
                const syncRepairService = yield* SyncRepairService;
                const accountBalanceRepository = yield* AccountBalanceRepository;
                const { account, first, second } = yield* seedIncomesOneHourApart();
                yield* setImportedAt(first.id, importedAt[0]);
                yield* setImportedAt(second.id, importedAt[1]);

                expect((yield* syncRepairService.previewDuplicates()).duplicateTransactionCount).toBe(isCopy ? 1 : 0);
                yield* syncRepairService.removeDuplicates();

                expect((yield* accountBalanceRepository.getLedgerBalances([account.id])).get(account.id)).toBe(
                    (isCopy ? 1 : 2) * PRIVATBANK_DUPLICATE_AMOUNT
                );
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(ONE_HOUR_APART_CASES)(
        'finds an income one hour after a merged one from $imports only when it is a copy: $isCopy',
        ({ importedAt, isCopy }) =>
            Effect.gen(function* () {
                const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
                const canonicalTransaction = yield* seedCanonicalTransfer(account.id);
                const merged = yield* seedPrivatbankIncome({
                    accountId: account.id,
                    externalId: 'privatbank-merged',
                    consolidationParentTransactionId: canonicalTransaction.id
                });
                yield* seedMovedEntry(canonicalTransaction.id, merged.id, account.id, 'privatbank-merged');
                const visible = yield* seedPrivatbankIncome({
                    accountId: account.id,
                    externalId: 'privatbank-visible',
                    operatedAt: ONE_HOUR_LATER
                });
                yield* setImportedAt(merged.id, importedAt[0]);
                yield* setImportedAt(visible.id, importedAt[1]);

                yield* expectDuplicateTransactionIds(isCopy ? [visible.id] : []);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(ONE_HOUR_APART_CASES)(
        'finds a transfer one hour after an equal one from $imports only when it is a copy: $isCopy',
        ({ importedAt, isCopy }) =>
            Effect.gen(function* () {
                const fromAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
                const toAccount = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-0356' });
                const [first, second] = yield* Effect.forEach([PRIVATBANK_DUPLICATE_OPERATED_AT, ONE_HOUR_LATER], (operatedAt, index) =>
                    seedPrivatbankCanonicalTransferPair({
                        amount: PRIVATBANK_DUPLICATE_AMOUNT,
                        fromAccountId: fromAccount.id,
                        operatedAt,
                        sourceExternalIdPrefix: `privatbank-transfer-${index}`,
                        title: 'На свою картку *0356',
                        toAccountId: toAccount.id
                    })
                );
                yield* setImportedAt(first.id, importedAt[0]);
                yield* setImportedAt(second.id, importedAt[1]);

                yield* expectDuplicateTransactionIds(isCopy ? [second.id] : []);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps two incomes one hour apart after a newer import confirmed both', () =>
        Effect.gen(function* () {
            const { first, second } = yield* seedIncomesOneHourApart();
            yield* setImportedAt(first.id, OLD_IMPORT_AT);
            yield* confirmByImport([second.id]);
            yield* expectDuplicateTransactionIds([second.id]);

            yield* confirmByImport([first.id]);
            yield* expectDuplicateTransactionIds([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([{ mergedIndex: null }, { mergedIndex: 0 }, { mergedIndex: 1 }, { mergedIndex: 2 }])(
        'keeps incomes one hour before and after an old one, because either can be the real one (merged: $mergedIndex)',
        ({ mergedIndex }) =>
            Effect.gen(function* () {
                const account = yield* seed.account({ externalSource: ExternalSourceEnum.PRIVATBANK, externalId: 'privatbank-8522' });
                const canonicalTransaction = yield* seedCanonicalTransfer(account.id);
                const incomes = yield* Effect.forEach(
                    [PRIVATBANK_DUPLICATE_OPERATED_AT, ONE_HOUR_EARLIER, ONE_HOUR_LATER],
                    (operatedAt, index) =>
                        seedPrivatbankIncome({
                            accountId: account.id,
                            externalId: `privatbank-${index}`,
                            operatedAt,
                            consolidationParentTransactionId: index === mergedIndex ? canonicalTransaction.id : null
                        })
                );
                yield* Effect.forEach(incomes, (income, index) =>
                    setImportedAt(income.id, index === 0 ? OLD_IMPORT_AT : STABLE_ID_IMPORT_AT)
                );
                if (isDefined(mergedIndex)) {
                    const merged = incomes[mergedIndex];
                    yield* testDb.run(sql`DELETE FROM transaction_entries WHERE transaction_id = ${merged.id}`);
                    yield* seedMovedEntry(canonicalTransaction.id, merged.id, account.id, `privatbank-${mergedIndex}`);
                }

                yield* expectDuplicateTransactionIds([]);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('removes every copy of an old income in one run', () =>
        Effect.gen(function* () {
            const { account, first, second } = yield* seedIncomesOneHourApart();
            const third = yield* seedPrivatbankIncome({
                accountId: account.id,
                externalId: 'privatbank-third',
                operatedAt: ONE_HOUR_LATER
            });
            yield* setImportedAt(first.id, OLD_IMPORT_AT);
            yield* setImportedAt(second.id, STABLE_ID_IMPORT_AT);

            yield* expectDuplicateTransactionIds([second.id, third.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps payments of different amounts that only share the fee', () =>
        Effect.gen(function* () {
            const { account, first, second } = yield* seedIncomesOneHourApart();
            yield* setImportedAt(first.id, OLD_IMPORT_AT);
            yield* testDb.run(sql`UPDATE transaction_entries SET amount = amount * 2 WHERE transaction_id = ${second.id}`);
            yield* Effect.forEach([first, second], ({ id }) =>
                insertOne(TransactionEntryEntityTable, {
                    transactionId: id,
                    accountId: account.id,
                    type: TransactionEntryTypeEnum.FEE,
                    amount: 100_000,
                    externalId: null,
                    exchangeRate: 1,
                    categoryId: null,
                    mccCategoryId: null,
                    originalTransactionId: null
                } satisfies TransactionEntryCreateEntityInterface)
            );

            yield* expectDuplicateTransactionIds([]);
        }).pipe(Effect.provide(TestLayer))
    );
});
