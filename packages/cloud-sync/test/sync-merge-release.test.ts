import { makeTestDbLayer } from '@budgie-at/test-kit';
import { UnconsolidationService } from '@budgie/consolidation';
import { Db, TransactionConsolidationRepository, TransactionRepository } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SyncAccountBalanceRefresher } from '../src/apply/service/sync-account-balance-refresher.service';
import { SyncMergeReleaseService } from '../src/apply/service/sync-merge-release.service';
import { SyncOutboxRepository } from '../src/outbox/repository/sync-outbox.repository';

const INNER_ID = 1;
const OUTER_ID = 2;

it.effect('undoes an outer merge before its inner merge, whichever was left first', () => {
    const undoneIds: number[] = [];
    const layer = Layer.effect(SyncMergeReleaseService, SyncMergeReleaseService.make).pipe(
        Layer.provide([
            TransactionRepository.layer,
            TransactionConsolidationRepository.layer,
            SyncOutboxRepository.layer,
            Layer.mock(UnconsolidationService, {
                collectAffectedAccountIds: () => Effect.succeed([]),
                unconsolidateById: mergeId => Effect.sync(() => void undoneIds.push(mergeId))
            }),
            Layer.mock(SyncAccountBalanceRefresher, { refresh: () => Effect.void })
        ]),
        Layer.provideMerge(makeTestDbLayer(null))
    );

    return Effect.gen(function* () {
        yield* Db.query(db =>
            db.$client.unsafe(
                `INSERT INTO transactions (id, sync_id, type, title, operated_at, exchange_rate, consolidation_type, consolidation_parent_transaction_id)
                VALUES (${OUTER_ID}, 'outer', 'TRANSFER', '', 0, 1, 'TRANSFER_PAIR', NULL), (${INNER_ID}, 'inner', 'TRANSFER', '', 0, 1, 'TRANSFER_PAIR', ${OUTER_ID})`
            )
        );
        yield* Effect.flatMap(SyncMergeReleaseService, service => service.separate([INNER_ID, OUTER_ID]));

        expect(undoneIds).toEqual([OUTER_ID, INNER_ID]);
    }).pipe(Effect.provide(layer));
});
