import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncPendingEntityTable,
    SyncRecordRepository,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { SyncApplyRepository } from '../../../../../packages/cloud-sync/src/apply/repository/sync-apply.repository';
import { explainQueryPlan, TestLayer } from '../../harness';

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

it.effect('finds stored and pending transfer halves once and saves the deleted leg only on its linked home', () =>
    Effect.gen(function* () {
        const apply = yield* SyncApplyRepository;
        const records = yield* SyncRecordRepository;
        const linkId = 'transfer-link';
        const payload = yield* encodeJson({ encryptedFields: { linkId } });
        const home = { syncZone: PERSONAL_SYNC_ZONE, syncId: 'home', recordType: SyncRecordTypeEnum.TRANSACTION, payload };
        const leg = { syncZone: HOUSEHOLD_SYNC_ZONE, syncId: linkId, recordType: SyncRecordTypeEnum.TRANSACTION_LEG, payload };
        const unrelated = yield* encodeJson({ encryptedFields: { nested: { linkId } } });

        yield* records.bulkUpsert([
            home,
            leg,
            { ...home, syncId: linkId, payload: null },
            { ...home, syncId: 'other', payload: unrelated },
            { ...home, syncId: 'broken', payload: '{' },
            { ...home, syncId: 'tag', recordType: SyncRecordTypeEnum.TAG }
        ]);
        yield* Db.query(db =>
            db.insert(SyncPendingEntityTable).values([
                { ...home, missingRecordType: 'accounts', missingSyncId: 'account' },
                { ...leg, missingRecordType: 'SchemaVersion', missingSyncId: leg.syncZone },
                { ...home, syncId: linkId, payload: '{', missingRecordType: 'accounts', missingSyncId: 'account' }
            ])
        );

        const family = yield* apply.findFamilyRecords(linkId);
        const lookup = yield* explainQueryPlan(apply.findFamilyRecords(linkId));
        const deletion = yield* explainQueryPlan(records.keepDeletedHalf(leg.syncZone, linkId));

        expect(family.map(row => `${row.isPending}/${row.syncZone}/${row.syncId}`).toSorted()).toEqual([
            '0/household/transfer-link',
            '0/personal/home',
            '0/personal/transfer-link',
            '1/personal/home',
            '1/personal/transfer-link'
        ]);
        expect((yield* records.find(home.syncZone, home.syncId))?.payload).toBe(
            yield* encodeJson({ encryptedFields: { linkId, deletedHalf: payload } })
        );
        expect((yield* records.find(home.syncZone, 'other'))?.payload).toBe(unrelated);
        expect(lookup.some(step => step.startsWith('SEARCH sync_record USING INDEX sync_record_link_id_idx'))).toBe(true);
        expect(lookup.some(step => step.startsWith('SEARCH sync_pending USING INDEX sync_pending_link_id_idx'))).toBe(true);
        expect(deletion.some(step => step.startsWith('SEARCH home USING INDEX sync_record_link_id_idx'))).toBe(true);
    }).pipe(Effect.provide([SyncApplyRepository.layer, SyncRecordRepository.layer, TestLayer]))
);
