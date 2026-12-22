import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SYNC_RECORD_SCHEMA_VERSION } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { applyOnDevice, queryRows } from '../../harness';
import { testDb } from '../../harness/scenario/test-db';

const WAITING_BEYOND_ONE_TRANSACTION = 260;

const category = (recordName: string, parentSyncId?: string) => ({
    systemFields: null,
    record: {
        recordType: SyncRecordTypeEnum.CATEGORY,
        recordName,
        zone: PERSONAL_SYNC_ZONE,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: { icon: 'Tag', title: recordName, ...(parentSyncId !== undefined && { parentSyncId }) }
    }
});

const children = (parent: string) =>
    Array.from({ length: WAITING_BEYOND_ONE_TRANSACTION }, (_value, index) => category(`${parent}-${index}`, parent));

describe('cloud-sync/waking waiting records', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('more records than one transaction wakes', it => {
        it.effect('applies every record once its missing row arrives, also those that wait a second time', () =>
            Effect.gen(function* () {
                yield* applyOnDevice(testDb, {
                    records: [...children('root'), ...children('middle'), category('middle', 'root')],
                    deletions: []
                });
                yield* applyOnDevice(testDb, { records: [category('root')], deletions: [] });

                expect(yield* queryRows(testDb, `SELECT sync_id FROM sync_pending`)).toEqual([]);
                expect(
                    yield* queryRows(testDb, `SELECT COUNT(*) AS total FROM categories WHERE title LIKE 'root%' OR title LIKE 'middle%'`)
                ).toEqual([{ total: 2 * WAITING_BEYOND_ONE_TRANSACTION + 2 }]);
            })
        );
    });
});
