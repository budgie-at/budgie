import { ICloudErrorCode } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import {
    failedSaveOf,
    flattenBatches,
    reconfigureAndAcknowledgeMeta,
    runSyncService,
    savedFrom,
    sentEvent,
    syncAccount,
    testDb
} from '../../harness';

import type { SyncServiceType } from '../../harness/cloud/sync-service-harness';

const JsonRecord = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.fromJsonString);

const pushAccount = (context: Parameters<typeof reconfigureAndAcknowledgeMeta>[0], service: SyncServiceType, title: string = 'Cash') =>
    Effect.gen(function* () {
        yield* syncAccount(context, service, title);

        const pushed = flattenBatches(context.transport.calls.savedBatches).findLast(({ recordType }) => recordType === 'Account');

        if (pushed === undefined) {
            return yield* Effect.die('account was not pushed');
        }

        return pushed;
    });

const serverConflictOf = (pushed: Effect.Success<ReturnType<typeof pushAccount>>, title: string) => ({
    ...failedSaveOf(pushed, ICloudErrorCode.SERVER_RECORD_CHANGED, 'changed', null),
    serverRecord: {
        zoneName: pushed.zoneName,
        ownerName: pushed.ownerName,
        recordName: pushed.recordName,
        recordType: pushed.recordType,
        systemFields: 'system-server',
        schemaVersion: pushed.schemaVersion,
        encryptedFields: { ...pushed.encryptedFields, title }
    }
});

const sendAcceptedSaveWithConflict = Effect.fnUntraced(function* (
    context: Parameters<typeof reconfigureAndAcknowledgeMeta>[0],
    service: SyncServiceType
) {
    const cash = yield* pushAccount(context, service);
    const card = yield* pushAccount(context, service, 'Card');

    yield* testDb.$client.unsafe(`UPDATE accounts SET title = title || ' edited'`);
    yield* service.drain;

    const accepted = flattenBatches(context.transport.calls.savedBatches).findLast(({ recordName }) => recordName === cash.recordName);

    expect(accepted).toBeDefined();

    return {
        acceptedSyncId: cash.recordName,
        event: sentEvent({
            savedRecords: savedFrom(isDefined(accepted) ? [accepted] : [], 'system-accepted'),
            failedSaves: [serverConflictOf(card, 'Their card')]
        })
    };
});

const touchedAccountsSince = (context: Parameters<typeof reconfigureAndAcknowledgeMeta>[0], index: number) =>
    context.automation.holder.results.slice(index).flatMap(result => result.touched['Account'] ?? []);

const readAccountTitles = testDb.$client
    .unsafe<{ readonly title: string }>('SELECT title FROM accounts')
    .pipe(Effect.map(rows => rows.map(({ title }) => title)));

describe('cloud-sync/sync-service automation', () => {
    it.effect('runs the post-apply automation on a record applied from a server conflict', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const pushed = yield* pushAccount(context, service);
                const automatedBefore = context.automation.holder.results.length;

                yield* service.handleSentChanges(sentEvent({ failedSaves: [serverConflictOf(pushed, 'Theirs')] }));

                expect(yield* readAccountTitles).toEqual(['Theirs']);
                expect(touchedAccountsSince(context, automatedBefore)).toEqual([pushed.recordName]);
            })
        )
    );

    it.effect('runs the post-apply automation once for every server conflict of one sent event', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const cash = yield* pushAccount(context, service);
                const card = yield* pushAccount(context, service, 'Card');
                const automatedBefore = context.automation.holder.results.length;

                yield* service.handleSentChanges(
                    sentEvent({ failedSaves: [serverConflictOf(cash, 'Their cash'), serverConflictOf(card, 'Their card')] })
                );

                expect((yield* readAccountTitles).sort()).toEqual(['Their card', 'Their cash']);
                expect(context.automation.holder.results).toHaveLength(automatedBefore + 1);
                expect(touchedAccountsSince(context, automatedBefore).sort()).toEqual([card.recordName, cash.recordName].sort());
            })
        )
    );

    it.effect('acknowledges the accepted saves of a sent event before automating its server conflicts', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const { acceptedSyncId, event } = yield* sendAcceptedSaveWithConflict(context, service);
                const automatedBefore = context.automation.holder.pendingSyncIds.length;

                yield* service.handleSentChanges(event);

                expect(context.automation.holder.pendingSyncIds).toHaveLength(automatedBefore + 1);
                expect(context.automation.holder.pendingSyncIds.at(-1)).not.toContain(acceptedSyncId);
            })
        )
    );

    it.effect.each(['sync_outbox', 'sync_pending'])('automates the server conflicts of a sent event whose %s cleanup fails', tableName =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const { acceptedSyncId, event } = yield* sendAcceptedSaveWithConflict(context, service);
                const automatedBefore = context.automation.holder.results.length;

                yield* testDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload) VALUES (?, ?, 'Account', 'Account', 'missing', '{}')`,
                    [PERSONAL_SYNC_ZONE, acceptedSyncId]
                );
                yield* testDb.$client.unsafe(
                    `CREATE TRIGGER fail_acknowledgement BEFORE DELETE ON ${tableName} WHEN OLD.sync_id = '${acceptedSyncId}' BEGIN SELECT RAISE(ABORT, 'acknowledgement failed'); END`
                );

                const exit = yield* Effect.exit(service.handleSentChanges(event));

                yield* testDb.$client.unsafe('DROP TRIGGER fail_acknowledgement');

                expect(Exit.isFailure(exit)).toBe(true);
                expect(context.automation.holder.results).toHaveLength(automatedBefore + 1);
            })
        )
    );

    it.effect('runs the post-apply automation on records resumed after a schema pause', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const pushed = yield* pushAccount(context, service);
                const payload = yield* Schema.encodeEffect(JsonRecord)({
                    recordType: pushed.recordType,
                    recordName: pushed.recordName,
                    zone: PERSONAL_SYNC_ZONE,
                    schemaVersion: pushed.schemaVersion,
                    encryptedFields: { ...pushed.encryptedFields, title: 'Resumed' }
                }).pipe(Effect.orDie);

                yield* service.stopEngine;
                yield* testDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload) VALUES (?, ?, 'Account', 'SchemaVersion', ?, ?)`,
                    [PERSONAL_SYNC_ZONE, pushed.recordName, PERSONAL_SYNC_ZONE, payload]
                );

                const automatedBefore = context.automation.holder.results.length;

                yield* service.reconfigure;

                expect(yield* readAccountTitles).toEqual(['Resumed']);
                expect(touchedAccountsSince(context, automatedBefore)).toContain(pushed.recordName);
            })
        )
    );
});
