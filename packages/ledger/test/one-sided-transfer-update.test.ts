import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import { Db, TransactionEntryTypeEnum, TransactionRepository, TransactionTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TransactionService } from '../src/transaction/service/transaction.service';

import { seed, TestLayer } from './ledger-test-layer';

const halves = [
    { type: TransactionTypeEnum.EXPENSE, entryType: TransactionEntryTypeEnum.CREDIT, balance: -5_000_000 },
    { type: TransactionTypeEnum.INCOME, entryType: TransactionEntryTypeEnum.DEBIT, balance: 5_000_000 }
] as const;

describe('TransactionService.updateById one-sided transfer', () => {
    it.effect.each(halves)('saves every detail and keeps the missing side empty: $entryType', ({ balance, type, entryType }) =>
        Effect.gen(function* () {
            const database = yield* Db;
            const testSeedService = yield* seed;
            const transactionService = yield* TransactionService;
            const account = yield* testSeedService.account();
            const category = yield* testSeedService.category('Gifts');
            const tag = yield* testSeedService.tag('family');
            const { id, fromAccountId, toAccountId } = yield* testSeedService.manualExpense({
                accountId: account.id,
                amount: 5_000_000,
                operatedAt: new Date('2026-06-01T10:00:00.000Z'),
                type
            });
            const saved = {
                type: TransactionTypeEnum.TRANSFER,
                title: 'Pocket money',
                comment: 'For June',
                operatedAt: new Date('2026-06-02T10:00:00.000Z'),
                fromAccountId,
                toAccountId,
                exchangeRate: 40
            };

            yield* database.$client.unsafe(`UPDATE transactions SET type = 'TRANSFER', exchange_rate = 40 WHERE id = ?`, [id]);
            yield* transactionService.updateById(id, {
                ...saved,
                tagIds: [tag.id],
                entries: [{ accountId: account.id, categoryId: category.id, mccCategoryId: null, amount: 5, type: entryType }]
            });

            const stored = yield* Effect.flatMap(TransactionRepository, repository => repository.getByIdWithEntries(id));

            expect(stored).toMatchObject({
                ...saved,
                entries: [{ accountId: account.id, categoryId: category.id, amount: 5_000_000, type: entryType }]
            });
            expect(stored?.entries).toHaveLength(1);
            expect(yield* database.$client.unsafe('SELECT tag_id AS tagId FROM transaction_tags')).toEqual([{ tagId: tag.id }]);
            expect(yield* database.$client.unsafe('SELECT account_id AS accountId, amount FROM account_balances')).toEqual([
                { accountId: account.id, amount: balance }
            ]);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(TestLayer))
    );
});
