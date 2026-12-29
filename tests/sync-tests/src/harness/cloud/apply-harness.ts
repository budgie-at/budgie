import { encodeJson } from '@budgie-at/test-kit';
import { SyncAccountBalanceRefresher, SyncApplyService, SyncUploadService, SyncOutboxRepository } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, Db, HOUSEHOLD_SYNC_ZONE, SyncRecordRepository } from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { FakeCloudDeliveryOptionsInterface } from './fake-cloud-delivery-options.interface';
import type { FakeCloudTransport } from './fake-cloud-transport';
import type { ShareCloudsInterface } from './share-harness';
import type { SyncUploadAcknowledgementInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

const refresherLayer = Layer.effect(
    SyncAccountBalanceRefresher,
    Effect.gen(function* () {
        const balances = yield* AccountBalanceIncrementalService;

        return {
            refresh: (accountIds: readonly number[]) =>
                balances
                    .updateBalancesByAccountIds([...accountIds])
                    .pipe(Effect.catchTags({ DepositNegativeBalanceError: () => Effect.void, AccountNotFoundError: () => Effect.void }))
        };
    })
).pipe(Layer.provide(AccountBalanceIncrementalService.layer));

export const deviceLayer = Layer.mergeAll(
    SyncApplyService.layer.pipe(Layer.provide(refresherLayer)),
    SyncRecordRepository.layer,
    SyncOutboxRepository.layer,
    SyncUploadService.layer,
    AccountBalanceIncrementalService.layer
);

export const onDevice = <A, E>(
    database: DB,
    effect: Effect.Effect<
        A,
        E,
        Db | SyncApplyService | SyncUploadService | SyncRecordRepository | SyncOutboxRepository | AccountBalanceIncrementalService
    >
) => effect.pipe(Effect.provide(deviceLayer), Effect.provideService(Db, database));

export const refreshAllBalances = (database: DB) =>
    onDevice(
        database,
        Effect.gen(function* () {
            const accounts = yield* database.$client.unsafe<{ readonly id: number }>('SELECT id FROM accounts');
            const balances = yield* AccountBalanceIncrementalService;

            yield* balances
                .updateBalancesByAccountIds(accounts.map(({ id }) => id))
                .pipe(Effect.catchTags({ DepositNegativeBalanceError: () => Effect.void, AccountNotFoundError: () => Effect.void }));
        })
    );

type PulledBatch = ReturnType<FakeCloudTransport['pull']>[number];

export const applyPulledBatches = (
    cloud: FakeCloudTransport,
    deviceId: string,
    options: FakeCloudDeliveryOptionsInterface,
    narrow: (batch: PulledBatch) => PulledBatch = batch => batch
) =>
    Effect.gen(function* () {
        const applyService = yield* SyncApplyService;

        const results = yield* Effect.forEach(cloud.pull(deviceId, options), batch => applyService.apply(narrow(batch), true));

        yield* applyService.applyAwaited([PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], result => Effect.sync(() => void results.push(result)));

        return results;
    });

const uploadBatch = (database: DB, clouds: ShareCloudsInterface, itemsForLater: Set<string>) =>
    onDevice(
        database,
        Effect.gen(function* () {
            const uploadService = yield* SyncUploadService;
            const outbox = yield* database.$client.unsafe<{
                readonly recordType: string;
                readonly syncZone: string;
                readonly syncId: string;
            }>(`SELECT record_type AS recordType, sync_zone AS syncZone, sync_id AS syncId FROM sync_outbox`);
            const recordTypes = new Map(outbox.map(row => [`${row.syncZone}|${row.syncId}`, row.recordType]));
            const batch = yield* uploadService.pending(
                10_000,
                itemsForLater,
                [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE],
                clouds.userName ?? null
            );

            if (batch.rejections.length > 0) {
                return yield* Effect.die(`upload rejected: ${encodeJson(batch.rejections)}`);
            }

            const acknowledgements: SyncUploadAcknowledgementInterface[] = [];

            const cloudFor = (zone: string): FakeCloudTransport => (zone === HOUSEHOLD_SYNC_ZONE ? clouds.household : clouds.personal);

            const recordRepository = yield* SyncRecordRepository;
            const applyService = yield* SyncApplyService;
            const findConflicts = Effect.fnUntraced(function* (records: (typeof batch.saves)[number]['records']) {
                const stored = yield* recordRepository.findByKeys(
                    records.map(({ zone, recordName }) => ({ syncZone: zone, syncId: recordName }))
                );
                const sent = records.map(({ zone, recordName }) => ({
                    zone,
                    recordName,
                    systemFields: stored.find(row => row.syncZone === zone && row.syncId === recordName)?.systemFields ?? null
                }));

                return {
                    isUnknown: sent.some(({ zone, recordName, systemFields }) => cloudFor(zone).isGone(zone, recordName, systemFields)),
                    conflicts: sent
                        .map(({ zone, recordName, systemFields }) => cloudFor(zone).findStale(zone, recordName, systemFields))
                        .filter(isDefined)
                };
            });

            const uploadSave = (save: (typeof batch.saves)[number]) => {
                const systemFields = save.records.map(record => cloudFor(record.zone).upload([record])[0]);

                for (const target of save.staleTargets) {
                    cloudFor(target.zone).remove('TransactionLeg', target.zone, target.recordName);
                }

                return {
                    syncZone: save.syncZone,
                    syncId: save.syncId,
                    syncRevision: save.syncRevision,
                    sentRecords: save.records.map((record, index) => ({ record, systemFields: systemFields[index] })),
                    deletedTargets: save.staleTargets
                };
            };

            for (const save of batch.saves) {
                const { isUnknown, conflicts } = yield* findConflicts(save.records);

                if (isUnknown) {
                    itemsForLater.add(`${save.syncZone}|${save.syncId}`);
                } else if (isNotEmptyArray(conflicts)) {
                    yield* Effect.forEach(conflicts, conflict => applyService.resolveConflict(conflict), { discard: true });
                    const waiting = yield* database.$client.unsafe(`SELECT 1 FROM sync_pending WHERE sync_zone = ? AND sync_id = ?`, [
                        save.syncZone,
                        save.syncId
                    ]);

                    if (isNotEmptyArray(waiting)) {
                        itemsForLater.add(`${save.syncZone}|${save.syncId}`);
                    }
                } else {
                    acknowledgements.push(uploadSave(save));
                }
            }
            for (const deletion of batch.deletions) {
                for (const target of deletion.targets) {
                    cloudFor(target.zone).remove(
                        recordTypes.get(`${target.zone}|${target.recordName}`) ?? 'TransactionLeg',
                        target.zone,
                        target.recordName
                    );
                }

                acknowledgements.push({
                    syncZone: deletion.syncZone,
                    syncId: deletion.syncId,
                    syncRevision: deletion.syncRevision,
                    sentRecords: [],
                    deletedTargets: deletion.targets
                });
            }

            for (const { sentRecords, deletedTargets } of acknowledgements) {
                for (const { zone, recordName } of [...sentRecords.map(({ record }) => record), ...deletedTargets]) {
                    yield* database.$client.unsafe(`DELETE FROM sync_pending WHERE sync_zone = ? AND sync_id = ?`, [zone, recordName]);
                }
            }

            yield* uploadService.acknowledge(acknowledgements);

            return batch;
        })
    );

export const drainOutbox = Effect.fnUntraced(function* (database: DB, clouds: ShareCloudsInterface) {
    const itemsForLater = new Set<string>();
    const first = yield* uploadBatch(database, clouds, itemsForLater);
    const saves = [...first.saves];
    const deletions = [...first.deletions];
    let batch = first;
    let rounds = 0;

    while (batch.saves.length + batch.deletions.length > 0) {
        rounds += 1;
        expect(rounds, 'the uploads never stop').toBeLessThan(100);
        batch = yield* uploadBatch(database, clouds, itemsForLater);
        saves.push(...batch.saves);
        deletions.push(...batch.deletions);
    }

    return { ...first, saves, deletions };
});

export const pushDevice = (database: DB, cloud: FakeCloudTransport) =>
    drainOutbox(database, { personal: cloud, household: cloud }).pipe(Effect.map(batch => batch.saves.length));

export const pullDevice = (database: DB, cloud: FakeCloudTransport, deviceId: string, options: FakeCloudDeliveryOptionsInterface = {}) =>
    onDevice(database, applyPulledBatches(cloud, deviceId, options));

export const readOutboxRows = (database: DB) =>
    database.$client.unsafe<{
        readonly recordType: string;
        readonly syncId: string;
        readonly operation: string;
        readonly changedColumns: string;
    }>(`SELECT record_type AS recordType, sync_id AS syncId, operation, changed_columns AS changedColumns FROM sync_outbox ORDER BY id`);
