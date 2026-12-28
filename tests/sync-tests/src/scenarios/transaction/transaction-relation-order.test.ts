import { LanguageEnum, TransactionViewRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { seed, testDb, TestLayer } from '../../harness';

describe('transaction/transaction-relation-order', () => {
    it.effect('reads an open transaction the same way after planner statistics are refreshed', () =>
        Effect.gen(function* () {
            const transactionViewRepository = yield* TransactionViewRepository;
            const account = yield* seed.account();
            const transaction = yield* seed.manualExpense({
                accountId: account.id,
                amount: 42_000_000,
                operatedAt: new Date('2026-03-10T12:00:00.000Z')
            });
            const firstTag = yield* seed.tag('First');
            const secondTag = yield* seed.tag('Second');

            yield* seed.transactionTag(transaction.id, secondTag.id);
            yield* seed.transactionTag(transaction.id, firstTag.id);

            const opened = yield* transactionViewRepository.getById(transaction.id, LanguageEnum.EN);

            expect(opened?.transactionTags.map(({ tagId }) => tagId)).toEqual([firstTag.id, secondTag.id]);

            yield* testDb.$client.unsafe('PRAGMA optimize');

            expect(yield* transactionViewRepository.getById(transaction.id, LanguageEnum.EN)).toEqual(opened);
        }).pipe(Effect.provide(TestLayer))
    );
});
