import { SyncOutboxRepository, ICLOUD_DEFAULT_OWNER_NAME } from '@budgie/cloud-sync';
import {
    PERSONAL_SYNC_ZONE,
    HOUSEHOLD_SYNC_ZONE,
    SyncDatabaseScopeEnum,
    SyncOutboxOperationEnum,
    SyncZoneRegistryRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { testDb, seedCrossZoneTransfer, reconfigureAndAcknowledgeMeta, runSyncService, savedFrom, sentEvent } from '../../harness';

const countLegRecords = testDb.$client
    .unsafe<{ readonly total: number }>("SELECT COUNT(*) AS total FROM sync_record WHERE record_type = 'TransactionLeg'")
    .pipe(Effect.map(([row]) => row.total));

const prepareStaleLeg = Effect.fnUntraced(function* (...[context, service]: Parameters<typeof reconfigureAndAcknowledgeMeta>) {
    const registry = yield* SyncZoneRegistryRepository;
    const outbox = yield* SyncOutboxRepository;
    const { sharedAccount, transfer } = yield* seedCrossZoneTransfer(testDb, HOUSEHOLD_SYNC_ZONE);

    yield* registry.upsert({
        zoneLabel: HOUSEHOLD_SYNC_ZONE,
        zoneName: 'Household',
        ownerName: ICLOUD_DEFAULT_OWNER_NAME,
        databaseScope: SyncDatabaseScopeEnum.PRIVATE,
        role: SyncZoneRoleEnum.OWNER
    });
    yield* reconfigureAndAcknowledgeMeta(context, service);

    const firstUpload = context.transport.calls.savedBatches.slice(1).flat();
    const leg = firstUpload.find(({ recordType }) => recordType === 'TransactionLeg');

    expect(leg?.zoneName).toBe('Household');

    yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(firstUpload, 'system-1') }));

    expect(yield* countLegRecords).toBe(1);

    yield* testDb.$client.unsafe('UPDATE accounts SET sync_zone = ? WHERE id = ?', [PERSONAL_SYNC_ZONE, sharedAccount.id]);
    yield* testDb.$client.unsafe('UPDATE transaction_entries SET sync_zone = ? WHERE account_id = ?', [
        PERSONAL_SYNC_ZONE,
        sharedAccount.id
    ]);
    yield* outbox.enqueue({
        recordType: 'Transaction',
        syncZone: PERSONAL_SYNC_ZONE,
        syncId: transfer.syncId ?? '',
        operation: SyncOutboxOperationEnum.SAVE,
        changedColumns: '[]'
    });

    const readTransfer = testDb.$client.unsafe<{ readonly systemFields: string; readonly pending: number }>(
        'SELECT system_fields AS systemFields, EXISTS(SELECT 1 FROM sync_outbox WHERE sync_id = sync_record.sync_id AND sync_zone = sync_record.sync_zone) AS pending FROM sync_record WHERE sync_id = ? AND sync_zone = ?',
        [transfer.syncId ?? '', PERSONAL_SYNC_ZONE]
    );

    return {
        readTransfer,
        transferId: transfer.syncId,
        staleTarget: { zoneName: 'Household', ownerName: ICLOUD_DEFAULT_OWNER_NAME, recordName: leg?.recordName },
        batchesBefore: context.transport.calls.savedBatches.length
    };
});

describe('cloud-sync/sync-service split transactions', () => {
    it.effect('deletes the stale leg record when a split transfer stops being split', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const { staleTarget, batchesBefore } = yield* prepareStaleLeg(context, service);
                yield* service.drain;

                const deleteIds = context.transport.calls.deletedBatches.flat();
                const resaved = context.transport.calls.savedBatches.slice(batchesBefore).flat();

                expect(deleteIds).toEqual([staleTarget]);
                expect(resaved.some(({ recordType }) => recordType === 'TransactionLeg')).toBe(false);
                expect(resaved.find(({ recordType }) => recordType === 'Transaction')?.encryptedFields['linkId']).toBeNull();

                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(resaved, 'system-2'), deletedRecords: deleteIds }));

                expect(yield* countLegRecords).toBe(0);
            })
        )
    );

    it.effect.each([
        { first: 'save', isSaveFirst: true },
        { first: 'delete', isSaveFirst: false }
    ])('retries only the stale leg delete after enqueue fails and commits both acknowledgements ($first first)', ({ isSaveFirst }) =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const { readTransfer, transferId, staleTarget, batchesBefore } = yield* prepareStaleLeg(context, service);
                const { calls, behavior } = context.transport;
                behavior.isDeleteFailing = true;
                expect(Exit.isFailure(yield* Effect.exit(service.drain))).toBe(true);
                expect(calls.deletedBatches).toHaveLength(0);
                behavior.isDeleteFailing = false;

                const transferSaves = () =>
                    calls.savedBatches
                        .slice(batchesBefore)
                        .flat()
                        .filter(record => record.recordName === transferId);
                const accepted = transferSaves();
                expect(accepted).toHaveLength(1);
                expect(accepted.some(record => record.recordType === 'Transaction' && record.zoneName === 'Personal')).toBe(true);
                const saved = sentEvent({ savedRecords: savedFrom(accepted, 'system-2') });
                if (isSaveFirst) {
                    yield* service.handleSentChanges(saved);
                    expect(calls.deletedBatches).toHaveLength(0);
                }

                yield* service.retry;
                const deleted = sentEvent({ deletedRecords: calls.deletedBatches.flat() });
                expect(deleted.deletedRecords).toEqual([staleTarget]);
                if (!isSaveFirst) {
                    yield* service.handleSentChanges(deleted);
                }

                expect.soft(transferSaves()).toEqual(accepted);
                expect(yield* readTransfer).toEqual([{ systemFields: 'system-1', pending: 1 }]);
                expect(yield* countLegRecords).toBe(1);

                yield* service.handleSentChanges(isSaveFirst ? deleted : saved);

                expect(yield* readTransfer).toEqual([{ systemFields: 'system-2', pending: 0 }]);
                expect(yield* countLegRecords).toBe(0);
                expect(calls.deletedBatches.flat()).toEqual([staleTarget]);
                expect(transferSaves()).toEqual(accepted);
            })
        )
    );
});
