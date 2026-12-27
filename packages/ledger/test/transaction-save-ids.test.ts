import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import { Db, TransactionEntryKindEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TransactionService } from '../src/transaction/service/transaction.service';

import { seed, TestLayer } from './ledger-test-layer';

import type { DB } from '@budgie/contracts';

interface SplitInterface {
    readonly amount: number;
    readonly account?: number;
    readonly category?: number;
    readonly type?: TransactionEntryTypeEnum;
}

interface SaveInterface {
    readonly comment?: string;
    readonly tags: readonly number[];
    readonly splits: readonly SplitInterface[];
}

interface SaveCaseInterface {
    readonly name: string;
    readonly saved: SaveInterface;
    readonly entries: readonly (string | null)[];
    readonly tags: readonly (string | null)[];
    readonly written: readonly string[];
}

const ENTRIES = ['0', '1', '2'];
const TAGS = ['0', '1'];
const FEE = { amount: 1, type: TransactionEntryTypeEnum.FEE };
const BEFORE: SaveInterface = { tags: [0, 1], splits: [{ amount: 4 }, { amount: 6, category: 1 }, FEE] };

const cases: readonly SaveCaseInterface[] = [
    { name: 'the comment', saved: { ...BEFORE, comment: 'lunch' }, entries: ENTRIES, tags: TAGS, written: ['comment'] },
    {
        name: 'an amount',
        saved: { ...BEFORE, splits: [{ amount: 9 }, BEFORE.splits[1], FEE] },
        entries: ENTRIES,
        tags: TAGS,
        written: ['transaction_entries']
    },
    {
        name: 'the account',
        saved: { ...BEFORE, splits: BEFORE.splits.map(split => ({ ...split, account: 1 })) },
        entries: ENTRIES,
        tags: TAGS,
        written: ['from_account_id', 'transaction_entries']
    },
    {
        name: 'a category',
        saved: { ...BEFORE, splits: [{ amount: 4, category: 0 }, BEFORE.splits[1], FEE] },
        entries: ENTRIES,
        tags: TAGS,
        written: ['transaction_entries']
    },
    {
        name: 'an added split',
        saved: { ...BEFORE, splits: [...BEFORE.splits.slice(0, 2), { amount: 3 }, FEE] },
        entries: [...ENTRIES, null],
        tags: TAGS,
        written: ['transaction_entries']
    },
    {
        name: 'the first split removed',
        saved: { ...BEFORE, splits: BEFORE.splits.slice(1) },
        entries: ['1', '2'],
        tags: TAGS,
        written: ['transaction_entries']
    },
    {
        name: 'the splits joined into one',
        saved: { ...BEFORE, splits: [{ amount: 10 }, FEE] },
        entries: ['0', '2'],
        tags: TAGS,
        written: ['transaction_entries']
    },
    {
        name: 'the fee removed',
        saved: { ...BEFORE, splits: BEFORE.splits.slice(0, 2) },
        entries: ['0', '1'],
        tags: TAGS,
        written: ['transaction_entries']
    },
    { name: 'another main tag', saved: { ...BEFORE, tags: [1, 0] }, entries: ENTRIES, tags: TAGS, written: ['transaction_tags'] },
    {
        name: 'the main tag replaced',
        saved: { ...BEFORE, tags: [2, 1] },
        entries: ENTRIES,
        tags: ['1', null],
        written: ['transaction_tags']
    }
];

const column = (database: DB, text: string) =>
    database.$client.unsafe<{ readonly value: string }>(text).pipe(Effect.map(rows => rows.map(({ value }) => value)));
const readSaved = (database: DB) =>
    Effect.all({
        entries: column(database, `SELECT sync_id AS value FROM transaction_entries ORDER BY id`),
        tags: column(database, `SELECT sync_id AS value FROM transaction_tags ORDER BY tag_id`),
        amounts: column(
            database,
            `SELECT (amount / 1000000) || ' ' || account_id || ' ' || COALESCE(category_id, '-') || ' ' || type || ' ' || kind || ' ' || category_source
                AS value FROM transaction_entries ORDER BY type = 'FEE', id`
        ),
        mainTags: column(database, `SELECT tag_id || '' AS value FROM transaction_tags ORDER BY is_primary DESC, tag_id`)
    });
const labelOf = (before: readonly string[], after: readonly string[]) =>
    after.map(syncId => (before.includes(syncId) ? `${before.indexOf(syncId)}` : null));

describe('TransactionService.updateById row ids', () => {
    it.effect.each(cases)('keeps the ids of the rows after saving $name', ({ saved, entries, tags, written }) =>
        Effect.gen(function* () {
            const database = yield* Db;
            const testSeedService = yield* seed;
            const transactionService = yield* TransactionService;
            const accounts = [yield* testSeedService.account(), yield* testSeedService.account()];
            const categories = [yield* testSeedService.category('Food'), yield* testSeedService.category('Fun')];
            const tagRows = [yield* testSeedService.tag('a'), yield* testSeedService.tag('b'), yield* testSeedService.tag('c')];
            const toInput = ({ comment = '', tags: tagIndexes, splits }: SaveInterface) => ({
                title: 'Shop',
                comment,
                type: TransactionTypeEnum.EXPENSE,
                operatedAt: new Date('2026-06-01T10:00:00.000Z'),
                fromAccountId: accounts[splits[0].account ?? 0].id,
                toAccountId: null,
                exchangeRate: 1,
                tagIds: tagIndexes.map(index => tagRows[index].id),
                entries: splits.map(({ amount, account = 0, category, type = TransactionEntryTypeEnum.CREDIT }) => ({
                    accountId: accounts[account].id,
                    categoryId: category === undefined ? null : categories[category].id,
                    mccCategoryId: null,
                    amount,
                    type
                }))
            });
            const { id } = yield* transactionService.createInternal({
                ...toInput(BEFORE),
                externalId: null,
                externalSource: null,
                consolidationType: null,
                consolidationParentTransactionId: null,
                updatedBy: null,
                amount: 10
            });

            yield* transactionService.updateById(id, toInput(BEFORE));

            const before = yield* readSaved(database);

            yield* database.$client.unsafe('DELETE FROM sync_outbox');
            yield* transactionService.updateById(id, toInput(saved));

            const after = yield* readSaved(database);
            const expected = toInput(saved);

            expect(labelOf(before.entries, after.entries)).toEqual(entries);
            expect(labelOf(before.tags, after.tags)).toEqual(tags);
            expect(after.amounts).toEqual(
                expected.entries.map(
                    entry =>
                        `${entry.amount} ${entry.accountId} ${entry.categoryId ?? '-'} ${entry.type} ${TransactionEntryKindEnum.PRIMARY} USER`
                )
            );
            expect(after.mainTags).toEqual(expected.tagIds.map(String));
            expect(
                yield* column(
                    database,
                    `SELECT value FROM sync_outbox, json_each(changed_columns) WHERE record_type = 'Transaction' AND value <> 'updated_by' ORDER BY 1`
                )
            ).toEqual(written);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(TestLayer))
    );
});
