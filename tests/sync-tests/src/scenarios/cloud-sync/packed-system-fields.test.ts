import { makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, PERSONAL_SYNC_ZONE, SyncRecordRepository, SyncRecordTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

const archiveOf = (syncId: string): string => btoa(`bplist00${syncId}${'\u0000'.repeat(1_000)}`);

const legacyIds = Array.from({ length: 25 }, (_, index) => `legacy-${index}`);

const readStored = Db.query(db =>
    db.$client.unsafe<{ readonly syncId: string; readonly systemFields: string | null; readonly updatedAt: number }>(
        'SELECT sync_id AS syncId, system_fields AS systemFields, updated_at AS updatedAt FROM sync_record ORDER BY rowid'
    )
);

const packAll = Effect.gen(function* () {
    const records = yield* SyncRecordRepository;
    let lastRowId: number | null = 0;

    while (lastRowId !== null) {
        lastRowId = yield* records.packStoredChunk(lastRowId);
    }
});

const testLayer = SyncRecordRepository.layer.pipe(Layer.provideMerge(makeTestDbLayer(null)));

describe('cloud-sync/packed system fields', () => {
    it.layer(testLayer, { excludeTestServices: true })('sync_record', it => {
        it.effect('packs rows stored by older builds without changing what sync reads', () =>
            Effect.gen(function* () {
                const records = yield* SyncRecordRepository;

                yield* Effect.forEach([...legacyIds, null], syncId =>
                    Db.query(db =>
                        db.$client.unsafe(
                            'INSERT INTO sync_record (sync_zone, sync_id, record_type, system_fields, payload, updated_at) VALUES (?, ?, ?, ?, ?, 0)',
                            [
                                PERSONAL_SYNC_ZONE,
                                syncId ?? 'unconfirmed',
                                SyncRecordTypeEnum.TRANSACTION,
                                syncId === null ? null : archiveOf(syncId),
                                '{}'
                            ]
                        )
                    )
                );
                yield* packAll;

                const stored = yield* readStored;

                expect(stored).toHaveLength(legacyIds.length + 1);
                expect(stored.every(({ updatedAt }) => updatedAt === 0)).toBe(true);
                expect(stored.filter(({ systemFields }) => systemFields?.startsWith('z1:'))).toHaveLength(legacyIds.length);
                expect(stored.at(-1)?.systemFields).toBeNull();

                const read = yield* records.findByKeys(legacyIds.map(syncId => ({ syncZone: PERSONAL_SYNC_ZONE, syncId })));

                expect(new Map(read.map(({ syncId, systemFields }) => [syncId, systemFields]))).toEqual(
                    new Map(legacyIds.map(syncId => [syncId, archiveOf(syncId)]))
                );
                expect((yield* records.find(PERSONAL_SYNC_ZONE, 'legacy-7'))?.systemFields).toBe(archiveOf('legacy-7'));

                yield* packAll;
                expect(yield* readStored).toEqual(stored);
            })
        );

        it.effect('packs new writes', () =>
            Effect.gen(function* () {
                const records = yield* SyncRecordRepository;
                const input = { syncZone: PERSONAL_SYNC_ZONE, recordType: SyncRecordTypeEnum.TAG, payload: '{}' };

                yield* records.upsert({ ...input, syncId: 'single', systemFields: archiveOf('single') });
                yield* records.bulkUpsert([{ ...input, syncId: 'bulk', systemFields: archiveOf('bulk') }]);
                yield* records.bulkUpsert([{ ...input, syncId: 'bulk', systemFields: archiveOf('bulk again') }]);

                const stored = (yield* readStored).filter(({ syncId }) => ['single', 'bulk'].includes(syncId));

                expect(stored.every(({ systemFields }) => systemFields?.startsWith('z1:'))).toBe(true);
                expect((yield* records.find(PERSONAL_SYNC_ZONE, 'single'))?.systemFields).toBe(archiveOf('single'));
                expect((yield* records.find(PERSONAL_SYNC_ZONE, 'bulk'))?.systemFields).toBe(archiveOf('bulk again'));
            })
        );
    });
});
