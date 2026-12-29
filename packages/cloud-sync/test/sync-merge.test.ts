import { makeTestDbLayer } from '@budgie-at/test-kit';
import { UnconsolidationService } from '@budgie/consolidation';
import { CategoryRepository, Db, SyncApplyStateRepository } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SyncAccountOwnershipRepository } from '../src/apply/repository/sync-account-ownership.repository';
import { SyncApplyRepository } from '../src/apply/repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../src/apply/repository/sync-leaving-account.repository';
import { SyncMergeRepository } from '../src/apply/repository/sync-merge.repository';
import { SyncPendingRepository } from '../src/apply/repository/sync-pending.repository';
import { SyncMergeService } from '../src/apply/service/sync-merge.service';
import { SyncOutboxRepository } from '../src/outbox/repository/sync-outbox.repository';

const INNER_ID = 1;
const OUTER_ID = 2;

it.effect('undoes an outer merge before its inner merge, whichever was left first', () => {
    const undoneIds: number[] = [];
    const layer = Layer.effect(SyncMergeService, SyncMergeService.make).pipe(
        Layer.provide([
            CategoryRepository.layer,
            SyncAccountOwnershipRepository.layer,
            SyncApplyRepository.layer,
            SyncApplyStateRepository.layer,
            SyncLeavingAccountRepository.layer,
            SyncMergeRepository.layer,
            SyncOutboxRepository.layer,
            SyncPendingRepository.layer,
            Layer.mock(UnconsolidationService, {
                collectAffectedAccountIds: () => Effect.succeed([]),
                unconsolidateById: mergeId => Effect.sync(() => void undoneIds.push(mergeId))
            })
        ]),
        Layer.provideMerge(makeTestDbLayer(null))
    );

    return Effect.gen(function* () {
        yield* Db.query(db =>
            db.$client.unsafe(
                `INSERT INTO transactions (id, sync_id, type, title, operated_at, exchange_rate, consolidation_type, consolidation_parent_transaction_id)
                VALUES (${OUTER_ID}, '00000000-0000-5000-8000-000000000002', 'TRANSFER', '', 0, 1, 'TRANSFER_PAIR', NULL), (${INNER_ID}, '00000000-0000-5000-8000-000000000001', 'TRANSFER', '', 0, 1, 'TRANSFER_PAIR', ${OUTER_ID})`
            )
        );
        yield* Effect.flatMap(SyncMergeService, service => service.endMerges([INNER_ID, OUTER_ID]));

        expect(undoneIds).toEqual([OUTER_ID, INNER_ID]);
    }).pipe(Effect.provide(layer));
});
