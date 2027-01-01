import { Db, SyncRecordTypeEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { SyncDocRepository } from '../../../../../packages/cloud-sync/src/own/repository/sync-doc.repository';
import { explainQueryPlan, TestLayer } from '../../harness';

const insertPayment = (zone: string, syncId: string, parent: string) =>
    Db.query(db =>
        db.$client.unsafe('INSERT INTO sync_record (sync_zone, sync_id, record_type, payload, updated_at) VALUES (?, ?, ?, ?, 0)', [
            zone,
            syncId,
            SyncRecordTypeEnum.TRANSACTION,
            JSON.stringify({ INTO: [{ consolidationParentTransactionSyncId: parent }, [0, 1, 'phone']] })
        ])
    );

it.effect('the payments merged into a payment are found through the index, not by reading every record', () =>
    Effect.gen(function* () {
        const docs = yield* SyncDocRepository;

        yield* insertPayment('OWN', 'confirmed-source', 'merge');
        yield* insertPayment('WAITING', 'waiting-source', 'merge');
        yield* insertPayment('OWN', 'other-source', 'other-merge');
        yield* insertPayment('FAMILY', 'family-source', 'merge');

        const group = yield* docs.findGroup(['merge']);
        const plan = yield* explainQueryPlan(docs.findGroup(['merge']));

        expect([...group.docs.keys()].toSorted()).toEqual(['confirmed-source', 'waiting-source']);
        expect(plan.some(step => step.startsWith('SEARCH sync_record USING INDEX sync_record_merge_parent_idx'))).toBe(true);
    }).pipe(Effect.provide([SyncDocRepository.layer, TestLayer]))
);
