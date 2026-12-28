import {
    DEFAULT_TRANSACTION_FILTER,
    DefaultCategoryTranslationEntityTable,
    LanguageEnum,
    PRECISION,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionViewRepository
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { convertTransactionToInput } from '../../../../../packages/app/src/transaction/utils/convert-transaction-to-input.util';
import { TestLayer } from '../../harness';
import { insertOne } from '../../harness/db/insert-one';
import { testDb } from '../../harness/scenario/test-db';
import { seed } from '../../harness/seed/seed';

import type { TransactionFilterInterface } from '@budgie/contracts';

const OLDER = new Date('2026-03-01T12:00:00Z');
const TIED = new Date('2026-03-02T12:00:00Z');
const NEWEST = new Date('2026-03-03T12:00:00Z');

const seedPageScenario = Effect.gen(function* () {
    const account = yield* seed.account();
    const otherAccount = yield* seed.account();
    const category = yield* seed.category('Page category');
    const tag = yield* seed.tag('Page tag');
    const expense = (operatedAt: Date, accountId: number, categoryId: number | null) =>
        seed.manualExpense({ accountId, amount: 10 * PRECISION, operatedAt, categoryId });

    yield* insertOne(DefaultCategoryTranslationEntityTable, {
        categoryId: category.id,
        language: LanguageEnum.UK,
        title: 'Категорія сторінки'
    });

    const older = yield* expense(OLDER, account.id, category.id);
    const tiedFirst = yield* expense(TIED, account.id, category.id);
    const tiedSecond = yield* expense(TIED, account.id, null);
    const tiedThird = yield* expense(TIED, account.id, category.id);
    const foreign = yield* expense(NEWEST, otherAccount.id, null);
    const deleted = yield* expense(NEWEST, account.id, category.id);
    const child = yield* expense(NEWEST, account.id, category.id);
    const transfer = yield* seed.directTransfer({
        exchangeRate: 1,
        operatedAt: OLDER,
        sourceAccountId: otherAccount.id,
        sourceAmount: PRECISION,
        sourceEntryExchangeRate: 1,
        targetAccountId: account.id,
        targetAmount: PRECISION,
        toIban: null
    });
    const adjustment = yield* insertOne(TransactionEntityTable, {
        type: TransactionTypeEnum.ADJUSTMENT,
        title: 'Page adjustment',
        operatedAt: OLDER,
        fromAccountId: account.id,
        exchangeRate: 1
    });
    yield* insertOne(TransactionEntryEntityTable, {
        transactionId: adjustment.id,
        accountId: account.id,
        type: TransactionEntryTypeEnum.CREDIT,
        amount: PRECISION
    });

    yield* testDb.update(TransactionEntityTable).set({ deletedAt: NEWEST }).where(eq(TransactionEntityTable.id, deleted.id));
    yield* testDb
        .update(TransactionEntityTable)
        .set({ consolidationParentTransactionId: transfer.id })
        .where(eq(TransactionEntityTable.id, child.id));
    yield* seed.transactionTag(tiedFirst.id, tag.id);
    yield* seed.transactionTag(older.id, tag.id);

    return {
        account,
        category,
        tag,
        ids: {
            older: older.id,
            tiedFirst: tiedFirst.id,
            tiedSecond: tiedSecond.id,
            tiedThird: tiedThird.id,
            foreign: foreign.id,
            transfer: transfer.id,
            adjustment: adjustment.id
        }
    };
});

const readPage = (limit: number, filter: Partial<TransactionFilterInterface>, language: LanguageEnum = LanguageEnum.EN) =>
    Effect.flatMap(TransactionViewRepository, repository =>
        repository.getAll(limit, { ...DEFAULT_TRANSACTION_FILTER, ...filter }, language)
    );

const readPageIds = (limit: number, filter: Partial<TransactionFilterInterface>) =>
    Effect.map(readPage(limit, filter), page => page.map(transaction => transaction.id));

describe('transaction/transaction-page', () => {
    it.effect('orders by date then id and keeps every page a prefix of the next across ties', () =>
        Effect.gen(function* () {
            const { account, ids } = yield* seedPageScenario;
            const expected = [ids.tiedThird, ids.tiedSecond, ids.tiedFirst, ids.adjustment, ids.transfer, ids.older];

            for (const limit of [1, 2, 4, 20]) {
                expect(yield* readPageIds(limit, { accountIds: [account.id] })).toEqual(expected.slice(0, limit));
            }

            expect(yield* readPageIds(20, {})).toEqual([ids.foreign, ...expected]);

            yield* testDb.run(sql`DROP INDEX transactions_operated_at_idx`);
            yield* testDb.run(sql`DROP INDEX transactions_visible_operated_idx`);
            expect(yield* readPageIds(2, { accountIds: [account.id] })).toEqual(expected.slice(0, 2));
            expect(yield* readPageIds(3, {})).toEqual([ids.foreign, ...expected.slice(0, 2)]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps tied rows 20 and 21 in order on expansion and shows the saved edit in both list and detail', () =>
        Effect.gen(function* () {
            const repository = yield* TransactionViewRepository;
            const service = yield* TransactionService;
            const account = yield* seed.account();
            const tag = yield* seed.tag('Saved tag');
            const expenses = yield* Effect.replicateEffect(
                seed.manualExpense({ accountId: account.id, amount: PRECISION, operatedAt: TIED }),
                22
            );
            const filter = { accountIds: [account.id] };
            const firstWithLookahead = yield* readPage(21, filter);
            const expanded = yield* readPage(41, filter);

            expect(expanded.map(row => row.id)).toEqual(expenses.map(row => row.id).reverse());
            expect(firstWithLookahead).toStrictEqual(expanded.slice(0, 21));

            const [selected] = expanded.slice(20);
            expect(yield* repository.getById(selected.id, LanguageEnum.EN)).toStrictEqual(selected);
            yield* service.updateById(selected.id, { ...convertTransactionToInput(selected), operatedAt: NEWEST, tagIds: [tag.id] });

            const [saved] = yield* readPage(21, filter);
            expect(saved).toMatchObject({ id: selected.id, operatedAt: NEWEST, transactionTags: [{ tagId: tag.id }] });
            expect(yield* repository.getById(selected.id, LanguageEnum.EN)).toStrictEqual(saved);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('applies nested filters before limiting the page', () =>
        Effect.gen(function* () {
            const { account, category, tag, ids } = yield* seedPageScenario;

            expect(yield* readPageIds(2, { categoryIds: [category.id] })).toEqual([ids.tiedThird, ids.tiedFirst]);
            expect(yield* readPageIds(2, { tagIds: [tag.id] })).toEqual([ids.tiedFirst, ids.older]);
            expect(yield* readPageIds(2, { tagIds: [], accountIds: [account.id] })).toEqual([ids.tiedThird, ids.tiedSecond]);
            expect(yield* readPageIds(2, { categoryIds: [] })).toEqual([ids.foreign, ids.tiedSecond]);
            expect(yield* readPageIds(20, { types: [TransactionTypeEnum.EXPENSE], date: { from: OLDER, to: OLDER } })).toEqual([
                ids.adjustment,
                ids.older
            ]);
            expect(yield* readPageIds(20, { amount: { from: null, to: 5 } })).toEqual([ids.adjustment, ids.transfer]);
            expect(
                yield* readPageIds(20, {
                    accountIds: [account.id],
                    categoryIds: [category.id],
                    tagIds: [tag.id],
                    types: [TransactionTypeEnum.EXPENSE]
                })
            ).toEqual([ids.tiedFirst, ids.older]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('hydrates translated relations on the uncategorized and filtered pages', () =>
        Effect.gen(function* () {
            const { account, category, tag, ids } = yield* seedPageScenario;
            const repository = yield* TransactionViewRepository;

            const [, , translated] = yield* readPage(3, { accountIds: [account.id] }, LanguageEnum.UK);
            expect(translated).toMatchObject({
                id: ids.tiedFirst,
                fromAccount: { id: account.id },
                entries: [{ categoryId: category.id, category: { title: 'Категорія сторінки' }, account: { id: account.id } }],
                transactionTags: [{ tag: { id: tag.id } }]
            });

            const uncategorized = yield* repository.getUncategorized(20, DEFAULT_TRANSACTION_FILTER, LanguageEnum.EN);
            expect(uncategorized.map(transaction => transaction.id)).toEqual([ids.foreign, ids.tiedSecond]);
            expect(
                yield* repository.getUncategorized(
                    20,
                    { ...DEFAULT_TRANSACTION_FILTER, types: [TransactionTypeEnum.INCOME] },
                    LanguageEnum.EN
                )
            ).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );
});
