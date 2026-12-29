import { PORTABLE_COPY_STATEMENTS } from '@app/@generic/drizzle/constant/portable-copy-statements.constant';
import { CommentEmbeddingRepository, MerchantEmbeddingRepository } from '@budgie/categorization';
import {
    CommentEmbeddingEntityTable,
    MerchantEmbeddingEntityTable,
    MerchantEmbeddingTagEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { seed, TestLayer, testQueryService } from '../../harness';
import { insertOne } from '../../harness/db/insert-one';
import { testDb } from '../../harness/scenario/test-db';

const readOutbox = testDb.$client.unsafe('SELECT * FROM sync_outbox ORDER BY sync_id');

const seedLearnedTransaction = Effect.fnUntraced(function* (title: string, comment: string, categoryId: number | null) {
    const account = yield* seed.account();
    const transaction = yield* insertOne(TransactionEntityTable, {
        type: TransactionTypeEnum.EXPENSE,
        title,
        comment,
        exchangeRate: 1,
        needsEmbedding: false
    });

    yield* insertOne(TransactionEntryEntityTable, {
        transactionId: transaction.id,
        accountId: account.id,
        type: TransactionEntryTypeEnum.CREDIT,
        amount: 0,
        categoryId
    });

    return transaction.id;
});

describe('embedding/portable-copy', () => {
    it.effect('leaves learned suggestions out of the copy and queues them to be learned again', () =>
        Effect.gen(function* () {
            const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
            const commentEmbeddingRepository = yield* CommentEmbeddingRepository;
            const category = yield* seed.category('Groceries');
            const tag = yield* seed.tag('Weekly');
            const merchantTransactionId = yield* seedLearnedTransaction('Corner shop', '', category.id);
            const commentTransactionId = yield* seedLearnedTransaction('', 'Apples', category.id);

            const uncategorizedTransactionId = yield* seedLearnedTransaction('Not categorized', '', null);

            yield* seed.transactionTag(merchantTransactionId, tag.id);
            const merchant = yield* insertOne(MerchantEmbeddingEntityTable, { title: 'Corner shop', categoryId: category.id });
            yield* insertOne(MerchantEmbeddingTagEntityTable, { merchantEmbeddingId: merchant.id, tagId: tag.id });
            yield* insertOne(CommentEmbeddingEntityTable, { comment: 'Apples', categoryId: category.id });
            const outbox = yield* readOutbox;

            yield* Effect.forEach(
                PORTABLE_COPY_STATEMENTS.filter(statement => statement.includes('migrated.')),
                statement => testDb.$client.unsafe(statement.replaceAll('migrated.', ''))
            );

            expect(yield* merchantEmbeddingRepository.countAll).toBe(0);
            expect(yield* commentEmbeddingRepository.countAll).toBe(0);
            expect(yield* merchantEmbeddingRepository.findPendingMerchantContexts(10)).toMatchObject([
                { title: 'Corner shop', categoryId: category.id, transactionIds: [merchantTransactionId], tagIds: [tag.id] }
            ]);
            expect(yield* commentEmbeddingRepository.findPendingCommentContexts(10)).toMatchObject([
                { comment: 'Apples', categoryId: category.id, transactionIds: [commentTransactionId] }
            ]);
            expect(yield* testDb.select().from(MerchantEmbeddingTagEntityTable)).toEqual([]);
            expect((yield* testQueryService.findTransactionById(uncategorizedTransactionId)).needsEmbedding).toBe(false);
            expect(yield* readOutbox).toEqual(outbox);
        }).pipe(Effect.provide([MerchantEmbeddingRepository.layer, CommentEmbeddingRepository.layer, TestLayer]))
    );
});
