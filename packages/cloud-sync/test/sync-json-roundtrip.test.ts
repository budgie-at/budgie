import { makeTestDbLayer } from '@budgie-at/test-kit';
import { PERSONAL_SYNC_ZONE, SyncRecordRepository, SyncRecordTypeEnum } from '@budgie/contracts';
import { expect, it, vi } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SyncApplyRepository } from '../src/apply/repository/sync-apply.repository';
import { SyncMergeRepository } from '../src/apply/repository/sync-merge.repository';
import { SyncChildApplyService } from '../src/apply/service/sync-child-apply.service';
import { SyncEntryApplyService } from '../src/apply/service/sync-entry-apply.service';
import { SyncEntryEditService } from '../src/apply/service/sync-entry-edit.service';
import { SyncMergeService } from '../src/apply/service/sync-merge.service';
import { readStoredMovedTo } from '../src/apply/utils/read-stored-moved-to.util';
import * as stringifySyncJsonModule from '../src/apply/utils/stringify-sync-json.util';
import { toSyncApplyItem } from '../src/apply/utils/to-sync-apply-item.util';
import { SYNC_RECORD_SCHEMA_VERSION } from '../src/mapping/constant/sync-record-schema-version.constant';

it.effect('readStoredMovedTo skips JSON parsing when movedTo marker is absent and reads it when present', () =>
    Effect.sync(() => {
        expect(readStoredMovedTo(null)).toBeNull();
        expect(readStoredMovedTo('not-even-json-without-marker')).toBeNull();
        expect(readStoredMovedTo('{"encryptedFields":{"title":"Groceries"}}')).toBeNull();
        expect(readStoredMovedTo('{"encryptedFields":{"movedTo":"Household"}}')).toBeNull();
        expect(readStoredMovedTo('{"encryptedFields":{"movedTo":"Household","deletedAt":1}}')).toBe('Household');
    })
);

it.effect('loadBase decodes stored records without invoking stringifySyncJson', () => {
    const stringifySpy = vi.spyOn(stringifySyncJsonModule, 'stringifySyncJson');
    const storedPayload = JSON.stringify({
        recordType: SyncRecordTypeEnum.TAG,
        recordName: 'tag-1',
        zone: PERSONAL_SYNC_ZONE,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: { title: 'Travel' }
    });

    const layer = Layer.effect(SyncEntryApplyService, SyncEntryApplyService.make).pipe(
        Layer.provide(
            Layer.mergeAll(
                Layer.mock(SyncApplyRepository, {}),
                Layer.mock(SyncMergeRepository, {}),
                Layer.mock(SyncEntryEditService, {}),
                Layer.mock(SyncMergeService, { isGenerated: () => false }),
                Layer.mock(SyncChildApplyService, {}),
                Layer.mock(SyncRecordRepository, {
                    findByKeys: () =>
                        Effect.succeed([
                            {
                                id: 1,
                                syncZone: PERSONAL_SYNC_ZONE,
                                syncId: 'tag-1',
                                recordType: SyncRecordTypeEnum.TAG,
                                systemFields: 'sys-1',
                                payload: storedPayload,
                                schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
                                updatedAt: new Date(0)
                            }
                        ])
                })
            )
        ),
        Layer.provideMerge(makeTestDbLayer(null))
    );

    return Effect.gen(function* () {
        const incomingItem = yield* toSyncApplyItem(
            {
                recordType: SyncRecordTypeEnum.TAG,
                recordName: 'tag-1',
                zone: PERSONAL_SYNC_ZONE,
                schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
                encryptedFields: { title: 'Travel Updated' }
            },
            null
        );

        stringifySpy.mockClear();

        const entryApplyService = yield* SyncEntryApplyService;
        const { baseRows } = yield* entryApplyService.loadBase(
            {
                incoming: [incomingItem],
                sources: [incomingItem],
                decoded: incomingItem.decoded,
                movedTo: null,
                movedFrom: null
            },
            false
        );

        expect(stringifySpy).not.toHaveBeenCalled();
        expect(baseRows.get('tags|tag-1')?.values['title']).toBe('Travel');
        stringifySpy.mockRestore();
    }).pipe(Effect.provide(layer));
});
