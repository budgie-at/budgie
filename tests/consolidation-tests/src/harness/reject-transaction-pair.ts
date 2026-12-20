import { Db, TransactionRejectedPairEntityTable } from '@budgie/contracts';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { testQueryService } from './test-context';

export const rejectTransactionPair = (leftTransactionId: number, rightTransactionId: number) =>
    Effect.gen(function* () {
        const left = yield* testQueryService.fetchTransactionById(leftTransactionId);
        const right = yield* testQueryService.fetchTransactionById(rightTransactionId);
        const [firstSyncId = '', secondSyncId = ''] = [left.syncId ?? '', right.syncId ?? ''].toSorted();

        expect(firstSyncId).not.toBe('');
        expect(secondSyncId).not.toBe('');

        yield* Db.query(db =>
            db.insert(TransactionRejectedPairEntityTable).values({ transactionId: rightTransactionId, firstSyncId, secondSyncId })
        );
    });
