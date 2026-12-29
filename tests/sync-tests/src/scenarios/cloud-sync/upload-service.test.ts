import { decodeJson, encodeJson } from '@budgie-at/test-kit';
import { SyncOutboxRepository, SyncUploadService } from '@budgie/cloud-sync';
import {
    HOUSEHOLD_SYNC_ZONE,
    SyncOutboxEntityTable,
    SyncOutboxOperationEnum,
    Db,
    ExternalSourceEnum,
    PERSONAL_SYNC_ZONE,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, onDevice, seed, testDb, OPERATED_AT } from '../../harness';

import type { SyncUploadSaveInterface } from '@budgie/cloud-sync';

const clearOutbox = testDb.$client.unsafe('DELETE FROM sync_outbox');

const seedPendingRows = (rows: number) =>
    testDb.$client.unsafe(
        `WITH RECURSIVE ids(id) AS (SELECT 1 UNION ALL SELECT id + 1 FROM ids WHERE id < ?)
        INSERT INTO sync_outbox (record_type, sync_zone, sync_id)
        SELECT 'Transaction', CASE WHEN id % 4 = 0 THEN 'personal' ELSE 'household' END, 'row-' || (10000 - id) FROM ids ORDER BY id`,
        [rows]
    );

const withUnorderedSelectsReversed = <A, E>(effect: Effect.Effect<A, E, SyncOutboxRepository | Db>) =>
    Effect.acquireUseRelease(
        testDb.$client.unsafe('PRAGMA reverse_unordered_selects = ON'),
        () => effect.pipe(Effect.provide(SyncOutboxRepository.layer), Effect.provideService(Db, testDb)),
        () => testDb.$client.unsafe('PRAGMA reverse_unordered_selects = OFF').pipe(Effect.orDie)
    );

const readOutbox = testDb.$client.unsafe<{ readonly syncId: string; readonly syncRevision: number; readonly changedColumns: string }>(
    'SELECT sync_id AS syncId, sync_revision AS syncRevision, changed_columns AS changedColumns FROM sync_outbox ORDER BY id'
);

const toAcknowledgement = (save: SyncUploadSaveInterface) => ({
    syncZone: save.syncZone,
    syncId: save.syncId,
    syncRevision: save.syncRevision,
    sentRecords: save.records.map(record => ({ record, systemFields: '{"changeTag":"1"}' })),
    deletedTargets: []
});

const withUpload = <A, E>(effect: Effect.Effect<A, E, SyncUploadService | Db>) =>
    effect.pipe(Effect.provide(SyncUploadService.layer), Effect.provideService(Db, testDb));

describe('cloud-sync/upload-service', () => {
    it.effect('does not encode held zone rows on repeated drains and encodes them when released', () =>
        withUpload(
            Effect.gen(function* () {
                const upload = yield* SyncUploadService;
                yield* seed.account({ title: 'Oversized'.repeat(200_000) });
                for (const attempt of [1, 2, 3]) {
                    const batch = yield* upload.pending(attempt * 10, new Set(), [], null);
                    expect(batch.saves).toEqual([]);
                    expect(batch.rejections).toEqual([]);
                }

                const released = yield* upload.pending(100, new Set(), [PERSONAL_SYNC_ZONE], null);
                expect(released.rejections).toHaveLength(1);
            })
        )
    );

    it.effect.each([
        { rows: 40, zones: [PERSONAL_SYNC_ZONE], limit: 200, isSorted: true },
        { rows: 40, zones: [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE], limit: 7, isSorted: true },
        { rows: 4000, zones: [PERSONAL_SYNC_ZONE], limit: 200, isSorted: true },
        { rows: 4004, zones: [PERSONAL_SYNC_ZONE], limit: 200, isSorted: false },
        { rows: 4000, zones: [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE], limit: 7, isSorted: false }
    ])('reads the first $limit of $rows pending rows of $zones in outbox order', ({ rows, zones, limit, isSorted }) =>
        withUnorderedSelectsReversed(
            Effect.gen(function* () {
                const outbox = yield* SyncOutboxRepository;

                yield* clearOutbox;
                yield* seedPendingRows(rows);

                const pending = yield* outbox.findPending(limit, zones);
                const plan = yield* explainQueryPlan(outbox.findPending(limit, zones));

                expect(pending.map(({ syncId, syncZone }) => ({ syncId, syncZone }))).toEqual(
                    Array.from({ length: rows }, (_, index) => ({
                        syncId: `row-${10_000 - index - 1}`,
                        syncZone: (index + 1) % 4 === 0 ? PERSONAL_SYNC_ZONE : HOUSEHOLD_SYNC_ZONE
                    }))
                        .filter(({ syncZone }) => zones.includes(syncZone))
                        .slice(0, limit)
                );
                expect(plan.some(step => step.includes('ORDER BY'))).toBe(isSorted);
                expect(plan.some(step => step === 'SCAN sync_outbox')).toBe(!isSorted);
                expect(plan.includes('SEARCH sync_outbox USING INTEGER PRIMARY KEY (rowid>?)')).toBe(!isSorted);
            })
        )
    );

    it.effect.each([
        { position: 'behind a paused backlog', leading: 0, sendable: 1001, firstId: 1, syncIdStep: -1, expected: [1502, 1503, 1504] },
        {
            position: 'around a paused backlog with negative ids',
            leading: 1,
            sendable: 1001,
            firstId: -5000,
            syncIdStep: -1,
            expected: [1, 1503, 1504]
        },
        {
            position: 'behind a paused backlog past the seek limit',
            leading: 0,
            sendable: 11_000,
            firstId: 1,
            syncIdStep: 1,
            expected: [1502, 1503, 1504]
        }
    ])('reads sendable rows $position in outbox order and skips the held one', ({ leading, sendable, firstId, syncIdStep, expected }) =>
        withUnorderedSelectsReversed(
            Effect.gen(function* () {
                const outbox = yield* SyncOutboxRepository;

                yield* clearOutbox;
                yield* testDb.$client.unsafe(
                    `WITH RECURSIVE ids(position) AS (SELECT 1 UNION ALL SELECT position + 1 FROM ids WHERE position < ?1 + 1500 + ?3)
                    INSERT INTO sync_outbox (id, record_type, sync_zone, sync_id)
                    SELECT position + ?2 - 1, 'Transaction', CASE WHEN position > ?1 AND position <= ?1 + 1500 THEN 'household' ELSE 'personal' END,
                        'row-' || (50000 + CAST(?4 AS INTEGER) * position) FROM ids ORDER BY position`,
                    [leading, firstId, sendable, syncIdStep]
                );
                yield* testDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                    VALUES ('personal', ?, 'Transaction', 'Account', 'missing', '{}')`,
                    [`row-${50_000 + syncIdStep * (leading + 1501)}`]
                );

                const pending = yield* outbox.findPending(3, [PERSONAL_SYNC_ZONE]);
                const plan = yield* explainQueryPlan(outbox.findPending(3, [PERSONAL_SYNC_ZONE]));

                expect(pending.map(({ syncId }) => syncId)).toEqual(expected.map(position => `row-${50_000 + syncIdStep * position}`));
                expect(plan).toContain('SEARCH sync_outbox USING INTEGER PRIMARY KEY (rowid>?)');
                expect(
                    plan.filter(step => step === 'SEARCH sync_outbox USING COVERING INDEX sync_outbox_record_unq (sync_zone=?)')
                ).toHaveLength(2);
            })
        )
    );

    it.effect.each([4000, 4004])('skips held deletes and saves among %i mixed-zone rows until released', rows =>
        withUnorderedSelectsReversed(
            Effect.gen(function* () {
                const outbox = yield* SyncOutboxRepository;
                const zones = [PERSONAL_SYNC_ZONE];
                const move = { syncZone: PERSONAL_SYNC_ZONE, syncId: 'row-9996' };
                const held = { syncZone: PERSONAL_SYNC_ZONE, syncId: 'row-9992' };
                const edited = { syncZone: PERSONAL_SYNC_ZONE, syncId: 'row-9988' };

                yield* clearOutbox;
                yield* seedPendingRows(rows);
                yield* outbox.enqueue({
                    recordType: SyncRecordTypeEnum.TRANSACTION,
                    syncZone: HOUSEHOLD_SYNC_ZONE,
                    syncId: move.syncId,
                    operation: SyncOutboxOperationEnum.SAVE,
                    changedColumns: encodeJson([`${SYNC_MOVED_FROM_MARKER_PREFIX}${PERSONAL_SYNC_ZONE}`])
                });
                yield* outbox.enqueue({
                    recordType: SyncRecordTypeEnum.TRANSACTION,
                    ...move,
                    operation: SyncOutboxOperationEnum.DELETE,
                    changedColumns: encodeJson([`${SYNC_MOVED_TO_MARKER_PREFIX}${HOUSEHOLD_SYNC_ZONE}`])
                });
                yield* testDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                    VALUES (?1, ?2, 'Transaction', 'Account', 'missing', '{}'), (?1, ?3, 'Transaction', 'Account', 'missing', '{}')`,
                    [PERSONAL_SYNC_ZONE, held.syncId, edited.syncId]
                );
                yield* outbox.enqueueTransactionSaves([edited], ['title']);

                const [deletion, save, edit, next] = yield* Db.query(db =>
                    db
                        .select()
                        .from(SyncOutboxEntityTable)
                        .where(eq(SyncOutboxEntityTable.syncZone, PERSONAL_SYNC_ZONE))
                        .orderBy(SyncOutboxEntityTable.id)
                        .limit(4)
                );

                expect(deletion).toMatchObject({ ...move, operation: SyncOutboxOperationEnum.DELETE, syncRevision: 2 });
                expect(save).toMatchObject({ ...held, changedColumns: '[]', syncRevision: 1 });
                expect(edit).toMatchObject({ ...edited, changedColumns: '["title"]', syncRevision: 2 });
                expect(edit.createdAt).toBeInstanceOf(Date);
                yield* outbox.acknowledge(HOUSEHOLD_SYNC_ZONE, move.syncId, 0);
                expect(yield* outbox.findPending(1, zones)).toEqual([edit]);
                expect(yield* outbox.findPending(2, zones)).toEqual([edit, next]);

                yield* outbox.acknowledge(HOUSEHOLD_SYNC_ZONE, move.syncId, 1);
                expect(yield* outbox.findPending(1, zones)).toEqual([deletion]);
                expect(yield* outbox.findPending(3, zones)).toEqual([deletion, edit, next]);

                yield* outbox.enqueueTransactionSaves([held], ['amount']);
                expect(yield* outbox.findPending(3, zones)).toEqual([
                    deletion,
                    { ...save, changedColumns: '["amount"]', syncRevision: 2 },
                    edit
                ]);
            })
        )
    );

    it.effect('reads nothing when every pending row waits in a paused zone', () =>
        Effect.gen(function* () {
            const outbox = yield* SyncOutboxRepository;

            yield* clearOutbox;
            yield* seedPendingRows(3);

            expect(yield* outbox.findPending(200, [PERSONAL_SYNC_ZONE])).toEqual([]);
            expect(yield* outbox.findPending(200, [])).toEqual([]);
        }).pipe(Effect.provide(SyncOutboxRepository.layer), Effect.provideService(Db, testDb))
    );

    it.effect('returns one record per changed aggregate in the aggregate zone', () =>
        withUpload(
            Effect.gen(function* () {
                const uploadService = yield* SyncUploadService;
                const account = yield* seed.account({ title: 'Cash' });

                yield* clearOutbox;
                yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Cafe' });

                const batch = yield* uploadService.pending(10, new Set(), [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], null);

                expect(batch.deletions).toHaveLength(0);
                expect(batch.rejections).toHaveLength(0);
                expect(batch.saves).toHaveLength(1);
                expect(batch.saves[0].records).toHaveLength(1);
                expect(batch.saves[0].records[0]).toMatchObject({
                    recordType: 'Transaction',
                    zone: PERSONAL_SYNC_ZONE,
                    encryptedFields: { refundAutoPairDisabled: false }
                });
                expect(batch.saves[0].records[0].recordName).toBe(batch.saves[0].syncId);
            })
        )
    );

    it.effect('keeps the outbox row when it was edited during the upload and stores the merge base', () =>
        withUpload(
            Effect.gen(function* () {
                const uploadService = yield* SyncUploadService;
                const account = yield* seed.account({ title: 'Cash' });
                const transaction = yield* seed.manualExpense({
                    accountId: account.id,
                    amount: 5_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Cafe'
                });
                const firstBatch = yield* uploadService.pending(10, new Set(), [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], null);
                const sent = firstBatch.saves.find(save => save.records[0].recordType === SyncRecordTypeEnum.TRANSACTION);

                if (sent === undefined) {
                    return yield* Effect.die('transaction save missing');
                }

                yield* testDb.$client.unsafe('UPDATE transactions SET title = ? WHERE id = ?', ['Cafe edited', transaction.id]);
                yield* uploadService.acknowledge([toAcknowledgement(sent)]);

                const remaining = yield* readOutbox;
                const [stored] = yield* testDb.$client.unsafe<{ readonly systemFields: string; readonly payload: string }>(
                    'SELECT system_fields AS systemFields, payload FROM sync_record WHERE sync_id = ?',
                    [sent.syncId]
                );

                expect(remaining.map(row => row.syncId)).toContain(sent.syncId);
                expect(stored.systemFields).toBe('{"changeTag":"1"}');
                expect(decodeJson(stored.payload)).toEqual(sent.records[0]);

                const secondBatch = yield* uploadService.pending(10, new Set(), [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], null);
                const resent = secondBatch.saves.find(save => save.syncId === sent.syncId);

                yield* uploadService.acknowledge([toAcknowledgement(resent ?? sent)]);

                expect((yield* readOutbox).map(row => row.syncId)).not.toContain(sent.syncId);
            })
        )
    );

    it.effect('emits a deletion by record name and zone for a deleted parent', () =>
        withUpload(
            Effect.gen(function* () {
                const uploadService = yield* SyncUploadService;
                const tag = yield* seed.tag('Coffee');
                const [identity] = yield* testDb.$client.unsafe<{ readonly syncId: string; readonly syncZone: string }>(
                    'SELECT sync_id AS syncId, sync_zone AS syncZone FROM tags WHERE id = ?',
                    [tag.id]
                );

                yield* clearOutbox;
                yield* testDb.$client.unsafe('DELETE FROM tags WHERE id = ?', [tag.id]);

                const batch = yield* uploadService.pending(10, new Set(), [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], null);

                expect(batch.saves).toHaveLength(0);
                expect(batch.deletions).toHaveLength(1);
                expect(batch.deletions[0].targets).toEqual([{ recordName: identity.syncId, zone: identity.syncZone }]);
            })
        )
    );

    it.effect('syncs owner_install_id in the bank integration record and never the token', () =>
        withUpload(
            Effect.gen(function* () {
                const uploadService = yield* SyncUploadService;
                const integration = yield* seed.bankIntegration({
                    provider: ExternalSourceEnum.MONOBANK,
                    token: 'secret-token',
                    label: 'Mono'
                });

                yield* testDb.$client.unsafe('UPDATE bank_integrations SET owner_install_id = ? WHERE id = ?', [
                    'install-a',
                    integration.id
                ]);

                const batch = yield* uploadService.pending(50, new Set(), [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], null);
                const save = batch.saves.find(candidate => candidate.records[0].recordType === SyncRecordTypeEnum.BANK_INTEGRATION);
                const fields = save?.records[0].encryptedFields ?? {};

                expect(Object.values(fields)).toContain('install-a');
                expect(encodeJson(fields)).not.toContain('secret-token');
            })
        )
    );
    it.effect('unions explicit enqueues with pending title edits', () =>
        onDevice(
            testDb,
            Effect.gen(function* () {
                const account = yield* seed.account({ title: 'Cash' });
                const transactionSyncId =
                    (yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Cafe' }))
                        .syncId ?? '';
                yield* clearOutbox;
                const repository = yield* SyncOutboxRepository;
                yield* repository.enqueue({
                    recordType: 'Transaction',
                    syncZone: PERSONAL_SYNC_ZONE,
                    syncId: transactionSyncId,
                    operation: SyncOutboxOperationEnum.SAVE,
                    changedColumns: '["title"]'
                });
                yield* repository.enqueue({
                    recordType: 'Transaction',
                    syncZone: PERSONAL_SYNC_ZONE,
                    syncId: transactionSyncId,
                    operation: SyncOutboxOperationEnum.SAVE,
                    changedColumns: '["transaction_entries"]'
                });
                expect(decodeJson((yield* readOutbox)[0].changedColumns)).toEqual(['title', 'transaction_entries']);
                const revision = (yield* readOutbox)[0].syncRevision;

                yield* repository.replaceChangedColumns(PERSONAL_SYNC_ZONE, transactionSyncId, '["title"]');
                expect(decodeJson((yield* readOutbox)[0].changedColumns)).toEqual(['title']);
                expect((yield* readOutbox)[0].syncRevision).toBe(revision + 1);
            })
        )
    );
});
