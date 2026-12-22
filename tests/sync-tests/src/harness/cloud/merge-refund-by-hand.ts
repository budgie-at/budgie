import { RefundConsolidationService } from '@budgie/consolidation';
import { Db } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { refreshAllBalances } from './apply-harness';
import { queryRows } from './share-harness';

import type { DB } from '@budgie/contracts';

export const mergeRefundByHand = (database: DB, expenseExternalId = 'rf-expense', refundExternalId = 'rf-refund-0') =>
    Effect.gen(function* () {
        const [{ id: expenseTransactionId }] = yield* queryRows<{ readonly id: number }>(
            database,
            `SELECT id FROM transactions WHERE external_id = ?`,
            [expenseExternalId]
        );
        const [{ id: refundIncomeTransactionId }] = yield* queryRows<{ readonly id: number }>(
            database,
            `SELECT id FROM transactions WHERE external_id = ?`,
            [refundExternalId]
        );

        yield* Effect.flatMap(RefundConsolidationService, service =>
            service.convertToRefund({ expenseTransactionId, refundIncomeTransactionId })
        ).pipe(Effect.provide(RefundConsolidationService.layer), Effect.provideService(Db, database));
        yield* refreshAllBalances(database);
    });
