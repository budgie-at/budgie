import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import {
    AccountBalanceRepository,
    AccountTypeEnum,
    CategoryRepository,
    CategorySourceEnum,
    Db,
    ExternalSourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    LanguageEnum,
    PRECISION,
    TagSourceEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTagsRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';

import { CategoryService } from '../src/category/service/category.service';
import { TransactionImportService } from '../src/transaction/service/transaction-import.service';
import { TransactionService } from '../src/transaction/service/transaction.service';
import { TransferCreationService } from '../src/transaction/service/transfer-creation.service';

import { seed, TestLayer } from './ledger-test-layer';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

const operatedAt = new Date(2026, 0, 15, 12, 0, 0);

const buildInput = (
    type: TransactionTypeEnum,
    entries: TransactionCreateInputInterface['entries'],
    externalId: string | null = null
): TransactionCreateInputInterface => ({
    type,
    title: 'Ledger test',
    amount: entries[0].amount,
    operatedAt,
    comment: '',
    fromAccountId: entries.find(entry => entry.type === TransactionEntryTypeEnum.CREDIT)?.accountId ?? null,
    toAccountId: entries.find(entry => entry.type === TransactionEntryTypeEnum.DEBIT)?.accountId ?? null,
    exchangeRate: 1,
    externalId,
    externalSource: externalId === null ? null : ExternalSourceEnum.ERSTE,
    updatedBy: null,
    tagIds: [],
    entries
});

const buildEntry = (accountId: number, type: TransactionEntryTypeEnum, amount: number, externalId: string | null = null) => ({
    accountId,
    type,
    kind: TransactionEntryKindEnum.PRIMARY,
    amount,
    categoryId: null,
    categorySource: CategorySourceEnum.USER,
    mccCategoryId: null,
    externalId
});

const getTagSources = Effect.fn(function* (transactionId: number) {
    const transactionTagsRepository = yield* TransactionTagsRepository;
    const transactionTags = yield* transactionTagsRepository.findByTransactionId(transactionId);

    return transactionTags.map(({ tagId, source }) => ({ tagId, source })).sort((left, right) => left.tagId - right.tagId);
});

const categoryMergeFixture = Effect.gen(function* () {
    const database = yield* Db;
    const fixtures = yield* seed;
    const service = yield* CategoryService;
    const repository = yield* CategoryRepository;
    const source = yield* fixtures.category('Source');
    const target = yield* fixtures.category('Target');

    return { database, fixtures, service, repository, source, target };
});

const categoryServiceFailingOnDelete = Layer.effect(CategoryService, CategoryService.make).pipe(
    Layer.provide(
        Layer.effect(
            CategoryRepository,
            Effect.map(CategoryRepository.make, categoryRepository => ({
                ...categoryRepository,
                deleteById: () => Effect.die(new Error('category delete failed'))
            }))
        )
    )
);

const getStoredBalance = Effect.fn(function* (accountId: number) {
    const accountBalanceRepository = yield* AccountBalanceRepository;
    const balances = yield* accountBalanceRepository.getByAccountIds([accountId]);

    return balances.at(0)?.amount;
});

describe('ledger', () => {
    it.effect('creating an expense updates the account balance', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const testSeedService = yield* seed;
            const account = yield* testSeedService.account({ type: AccountTypeEnum.CASH });

            yield* transactionService.bulkCreate([
                buildInput(TransactionTypeEnum.EXPENSE, [buildEntry(account.id, TransactionEntryTypeEnum.CREDIT, 25)])
            ]);

            expect(yield* getStoredBalance(account.id)).toBe(-25 * PRECISION);
            yield* assertStoredBalancesMatchLedger(yield* Db);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('a transfer between accounts keeps stored balances equal to the ledger', () =>
        Effect.gen(function* () {
            const transferCreationService = yield* TransferCreationService;
            const testSeedService = yield* seed;
            const fromAccount = yield* testSeedService.account({ type: AccountTypeEnum.CASH, title: 'From' });
            const toAccount = yield* testSeedService.account({ type: AccountTypeEnum.CASH, title: 'To' });

            yield* transferCreationService.createInternalTransfer(
                buildInput(TransactionTypeEnum.TRANSFER, [
                    buildEntry(fromAccount.id, TransactionEntryTypeEnum.CREDIT, 40),
                    buildEntry(toAccount.id, TransactionEntryTypeEnum.DEBIT, 40)
                ])
            );

            expect(yield* getStoredBalance(fromAccount.id)).toBe(-40 * PRECISION);
            expect(yield* getStoredBalance(toAccount.id)).toBe(40 * PRECISION);
            yield* assertStoredBalancesMatchLedger(yield* Db);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('re-importing entries with the same external id is idempotent', () =>
        Effect.gen(function* () {
            const transactionImportService = yield* TransactionImportService;
            const testSeedService = yield* seed;
            const account = yield* testSeedService.account({ type: AccountTypeEnum.CASH });
            const input = buildInput(
                TransactionTypeEnum.EXPENSE,
                [buildEntry(account.id, TransactionEntryTypeEnum.CREDIT, 10, 'erste-1')],
                'erste-1'
            );

            const [imported] = yield* Effect.map(
                transactionImportService.bulkUpsertPreparedImported(transactionImportService.prepareImportedInputs([input], new Map())),
                ({ transactions }) => transactions
            );
            const reimported = yield* Effect.map(
                transactionImportService.bulkUpsertPreparedImported(
                    transactionImportService.prepareImportedInputs([input], new Map([['erste-1', imported.id]]))
                ),
                ({ transactions }) => transactions
            );

            expect(reimported.map(({ id }) => id)).toStrictEqual([imported.id]);
            expect(yield* getStoredBalance(account.id)).toBe(-10 * PRECISION);
            yield* assertStoredBalancesMatchLedger(yield* Db);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps only the latest replacement entries when a batch updates the same transaction twice', () =>
        Effect.gen(function* () {
            const transactionImportService = yield* TransactionImportService;
            const transactionRepository = yield* TransactionRepository;
            const testSeedService = yield* seed;
            const account = yield* testSeedService.account({ type: AccountTypeEnum.CASH });
            const initialInput = buildInput(
                TransactionTypeEnum.EXPENSE,
                [buildEntry(account.id, TransactionEntryTypeEnum.CREDIT, 10, 'erste-dup-1')],
                'erste-dup-1'
            );

            const [imported] = yield* Effect.map(
                transactionImportService.bulkUpsertPreparedImported(
                    transactionImportService.prepareImportedInputs([initialInput], new Map())
                ),
                ({ transactions }) => transactions
            );
            const firstUpdate = buildInput(
                TransactionTypeEnum.EXPENSE,
                [buildEntry(account.id, TransactionEntryTypeEnum.CREDIT, 15, 'erste-dup-1')],
                'erste-dup-1'
            );
            const secondUpdate: TransactionCreateInputInterface = {
                ...buildInput(
                    TransactionTypeEnum.EXPENSE,
                    [buildEntry(account.id, TransactionEntryTypeEnum.CREDIT, 20, 'erste-dup-2')],
                    'erste-dup-2'
                ),
                externalIdAliases: ['erste-dup-1']
            };

            yield* transactionImportService.bulkUpsertPreparedImported(
                transactionImportService.prepareImportedInputs([firstUpdate, secondUpdate], new Map([['erste-dup-1', imported.id]]))
            );

            const [reloaded] = yield* transactionRepository.findByIds([imported.id]);

            expect(reloaded.entries).toHaveLength(1);
            expect(reloaded.entries[0].amount).toBe(20 * PRECISION);
            expect(yield* getStoredBalance(account.id)).toBe(-20 * PRECISION);
            yield* assertStoredBalancesMatchLedger(yield* Db);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps tag sources on an edit with the same tag set and confirms every tag as USER once the set changes', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const testSeedService = yield* seed;
            const account = yield* testSeedService.account({ type: AccountTypeEnum.CASH });
            const userTag = yield* testSeedService.tag('Ledger user tag');
            const ruleTag = yield* testSeedService.tag('Ledger rule tag');
            const addedTag = yield* testSeedService.tag('Ledger added tag');
            const entries = [buildEntry(account.id, TransactionEntryTypeEnum.CREDIT, 5)];

            const [transaction] = yield* transactionService.bulkCreate([
                { ...buildInput(TransactionTypeEnum.EXPENSE, entries), tagIds: [userTag.id], ruleTagIds: [ruleTag.id] }
            ]);
            const createdSources = yield* getTagSources(transaction.id);

            yield* transactionService.updateById(transaction.id, { entries, tagIds: [ruleTag.id, userTag.id] });
            const unchangedSetSources = yield* getTagSources(transaction.id);

            yield* transactionService.updateById(transaction.id, { entries, tagIds: [ruleTag.id, addedTag.id] });
            const changedSetSources = yield* getTagSources(transaction.id);

            expect(createdSources).toStrictEqual([
                { tagId: userTag.id, source: TagSourceEnum.USER },
                { tagId: ruleTag.id, source: TagSourceEnum.RULE }
            ]);
            expect(unchangedSetSources).toStrictEqual(createdSources);
            expect(changedSetSources).toStrictEqual([
                { tagId: ruleTag.id, source: TagSourceEnum.USER },
                { tagId: addedTag.id, source: TagSourceEnum.USER }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects a stale category deletion without losing its translation or entry, then merges it', () =>
        Effect.gen(function* () {
            const { database, fixtures, service, repository, source, target } = yield* categoryMergeFixture;
            const transactionRepository = yield* TransactionRepository;
            const account = yield* fixtures.account({ type: AccountTypeEnum.CASH });

            yield* database.$client.unsafe('INSERT INTO default_category_translations (category_id, language, title) VALUES (?, ?, ?)', [
                source.id,
                LanguageEnum.EN,
                'Translated'
            ]);
            expect(yield* service.countTransactionEntries(source.id)).toBe(0);
            const expense = yield* fixtures.manualExpense({ accountId: account.id, amount: PRECISION, operatedAt, categoryId: source.id });
            const readExpense = transactionRepository.findByIds([expense.id]);
            const [original] = yield* readExpense;
            const entry = { id: original.entries[0].id, amount: PRECISION };

            expect((yield* Effect.flip(service.deleteById(source.id)))._tag).toBe('DbError');
            expect(yield* repository.findById(source.id, LanguageEnum.EN)).toMatchObject([{ title: 'Translated' }]);
            expect(yield* service.countTransactionEntries(source.id)).toBe(1);
            expect(yield* readExpense).toMatchObject([{ entries: [{ ...entry, categoryId: source.id }] }]);

            yield* service.mergeInto(source.id, target.id);
            expect(yield* repository.findById(source.id, LanguageEnum.EN)).toEqual([]);
            expect(yield* service.countTransactionEntries(target.id)).toBe(1);
            expect(yield* readExpense).toMatchObject([{ entries: [{ ...entry, categoryId: target.id }] }]);
            yield* database.$client.unsafe('UPDATE transaction_entries SET deleted_at = 1 WHERE category_id = ?', [target.id]);
            expect((yield* Effect.flip(service.deleteById(target.id)))._tag).toBe('DbError');
            expect(yield* service.countTransactionEntries(target.id)).toBe(1);
            expect(yield* database.$client.unsafe('PRAGMA foreign_key_check')).toEqual([]);
        }).pipe(Effect.provide([TestLayer, CategoryService.layer, CategoryRepository.layer]))
    );

    it.effect('rolls back both entries when a read-only entry references a personal category being merged', () =>
        Effect.gen(function* () {
            const { database, fixtures, service, repository, source, target } = yield* categoryMergeFixture;
            const account = yield* fixtures.account({ type: AccountTypeEnum.CASH });
            const expense = { accountId: account.id, amount: PRECISION, operatedAt, categoryId: source.id };
            const own = yield* fixtures.manualExpense(expense);
            const shared = yield* fixtures.manualExpense(expense);

            yield* database.$client.unsafe('UPDATE transaction_entries SET sync_zone = ? WHERE transaction_id = ?', ['partner', shared.id]);
            const entries = database.$client.unsafe('SELECT * FROM transaction_entries WHERE transaction_id IN (?, ?) ORDER BY id', [
                own.id,
                shared.id
            ]);
            const original = yield* entries;

            expect(original).toHaveLength(2);
            expect((yield* Effect.flip(service.mergeInto(source.id, target.id)))._tag).toBe('DbError');
            expect(yield* entries).toEqual(original);
            expect(yield* repository.findById(source.id, LanguageEnum.EN)).toHaveLength(1);
        }).pipe(Effect.provide([TestLayer, CategoryService.layer, CategoryRepository.layer]))
    );

    it.effect('rejects deletion and merging of unreferenced categories in the same read-only zone', () =>
        Effect.gen(function* () {
            const { database, service, repository, source, target } = yield* categoryMergeFixture;

            yield* database.$client.unsafe('UPDATE categories SET sync_zone = ? WHERE id IN (?, ?)', ['partner', source.id, target.id]);
            expect((yield* Effect.flip(repository.reassignTransactionEntries(source.id, target.id)))._tag).toBe('DbError');
            expect((yield* Effect.flip(service.mergeInto(source.id, target.id)))._tag).toBe('DbError');
            expect((yield* Effect.flip(service.deleteById(source.id)))._tag).toBe('DbError');
        }).pipe(Effect.provide([TestLayer, CategoryService.layer, CategoryRepository.layer]))
    );

    it.effect('requires two distinct active categories in one zone even when the source has no entries', () =>
        Effect.gen(function* () {
            const database = yield* Db;
            const fixtures = yield* seed;
            const service = yield* CategoryService;
            const source = yield* fixtures.category('Source');
            const target = yield* fixtures.category('Target');

            expect((yield* Effect.flip(service.mergeInto(source.id, source.id)))._tag).toBe('DbError');
            expect((yield* Effect.flip(service.mergeInto(source.id, -1)))._tag).toBe('DbError');
            yield* database.$client.unsafe('UPDATE categories SET deleted_at = 1 WHERE id = ?', [target.id]);
            expect((yield* Effect.flip(service.mergeInto(source.id, target.id)))._tag).toBe('DbError');
            yield* database.$client.unsafe('UPDATE categories SET deleted_at = NULL, sync_zone = ? WHERE id = ?', [
                HOUSEHOLD_SYNC_ZONE,
                target.id
            ]);
            expect((yield* Effect.flip(service.mergeInto(source.id, target.id)))._tag).toBe('DbError');
            yield* service.deleteById(source.id);
            expect((yield* Effect.flip(service.deleteById(source.id)))._tag).toBe('DbError');
        }).pipe(Effect.provide(Layer.merge(TestLayer, CategoryService.layer)))
    );

    it.effect('rolls back the entry reassignment when merging a category fails to delete the source', () =>
        Effect.gen(function* () {
            const testSeedService = yield* seed;
            const account = yield* testSeedService.account({ type: AccountTypeEnum.CASH });
            const sourceCategory = yield* testSeedService.category('Source');
            const targetCategory = yield* testSeedService.category('Target');
            yield* testSeedService.manualExpense({
                accountId: account.id,
                amount: 5 * PRECISION,
                operatedAt,
                categoryId: sourceCategory.id
            });

            const exit = yield* Effect.exit(
                Effect.flatMap(CategoryService, categoryService => categoryService.mergeInto(sourceCategory.id, targetCategory.id)).pipe(
                    Effect.provide(categoryServiceFailingOnDelete)
                )
            );
            const categoryRepository = yield* CategoryRepository;

            expect(Exit.isFailure(exit)).toBe(true);
            expect(yield* categoryRepository.countTransactionEntries(sourceCategory.id)).toBe(1);
            expect(yield* categoryRepository.countTransactionEntries(targetCategory.id)).toBe(0);
        }).pipe(Effect.provide(Layer.merge(TestLayer, CategoryRepository.layer)))
    );
});
