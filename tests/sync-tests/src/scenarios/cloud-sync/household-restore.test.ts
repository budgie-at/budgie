import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { cloudSyncStatusAtom } from '@app/cloud-sync/constant/cloud-sync-status-atom.constant';
import { TestSeedService, assertStoredBalancesMatchLedger, makeTestDbLayer } from '@budgie-at/test-kit';
import {
    CloudSyncRestorePhaseEnum,
    CloudSyncStatusEnum,
    ICloudParticipantRole,
    ICloudSyncScope,
    SYNC_RECORD_SCHEMA_VERSION
} from '@budgie/cloud-sync';
import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncDatabaseScopeEnum,
    SyncIdentityRepository,
    SyncZoneRegistryRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FakeCloudTransport,
    testDb,
    countRows,
    HOUSEHOLD_CLOUD_ZONE,
    joinMember,
    OWNER_RECORD_NAME,
    participantsFor,
    readPersonalBalances,
    seedHouseholdLedger,
    fetchedEvent,
    makeSyncServiceContext,
    metaWith,
    syncService
} from '../../harness';

import type { SyncServiceType } from '../../harness';
import type { DB } from '@budgie/contracts';

const startRestore = (database: DB, role: SyncZoneRoleEnum, isPrivateFirst = true) => {
    const context = makeSyncServiceContext(database);

    context.store.holder.state = { ...context.store.holder.state, restorePhase: CloudSyncRestorePhaseEnum.PENDING };

    return {
        context,
        run: Effect.gen(function* () {
            const registry = yield* SyncZoneRegistryRepository;
            const service = yield* syncService;
            const identity = yield* SyncIdentityRepository;

            yield* registry.upsert({
                zoneLabel: HOUSEHOLD_SYNC_ZONE,
                zoneName: HOUSEHOLD_CLOUD_ZONE,
                ownerName: role === SyncZoneRoleEnum.OWNER ? '__defaultOwner__' : OWNER_RECORD_NAME,
                databaseScope: role === SyncZoneRoleEnum.OWNER ? SyncDatabaseScopeEnum.PRIVATE : SyncDatabaseScopeEnum.SHARED,
                role
            });
            context.transport.behavior.zoneMeta = metaWith(yield* identity.ensureLineageId());
            yield* service.reconfigure;
            context.transport.behavior.zoneInventory = (yield* database.$client.unsafe<{
                readonly recordName: string;
                readonly recordType: string;
            }>(`SELECT sync_id AS recordName, record_type AS recordType FROM sync_record WHERE sync_zone = ?`, [PERSONAL_SYNC_ZONE])).map(
                ({ recordName, recordType }) => ({ recordName, recordType })
            );
            yield* service.handleFetchedChanges(fetchedEvent([metaWith(yield* identity.ensureLineageId())]));
            if (isPrivateFirst) {
                yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
            }

            return service;
        })
    };
};

const ZONE_CASES = [
    { zoneName: HOUSEHOLD_CLOUD_ZONE, waiting: [HOUSEHOLD_SYNC_ZONE] },
    { zoneName: 'Personal', waiting: [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE] }
] as const;

const ROLE_ZONE_CASES = [SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT].flatMap(role =>
    ZONE_CASES.map(zoneCase => ({ ...zoneCase, role }))
);

const newerTag = (role: SyncZoneRoleEnum, zoneName: string) => ({
    ...metaWith(''),
    ...(role === SyncZoneRoleEnum.PARTICIPANT && zoneName === HOUSEHOLD_CLOUD_ZONE && { ownerName: OWNER_RECORD_NAME }),
    zoneName,
    recordName: 'newer-tag',
    recordType: 'Tag',
    schemaVersion: SYNC_RECORD_SCHEMA_VERSION + 1
});

const finishFetch = (service: SyncServiceType) =>
    Effect.forEach([ICloudSyncScope.PRIVATE, ICloudSyncScope.SHARED], scope => service.handleDidFetch({ scope }));

const addRestoredTags = testDb.$client
    .unsafe(
        `INSERT INTO tags (sync_id, sync_zone, title, title_search) VALUES ('gone-personal', ?, 'Gone', 'gone'), ('gone-household', ?, 'Gone', 'gone')`,
        [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
    )
    .pipe(
        Effect.andThen(
            testDb.$client.unsafe(
                `INSERT INTO sync_record (sync_zone, sync_id, record_type, system_fields, updated_at)
                SELECT sync_zone, sync_id, 'Tag', 'old', 1 FROM tags WHERE sync_id LIKE 'gone-%'`
            )
        )
    );

const goneTagZones = testDb.$client
    .unsafe<{ readonly zone: string }>(`SELECT sync_zone AS zone FROM tags WHERE sync_id LIKE 'gone-%' ORDER BY sync_zone`)
    .pipe(Effect.map(rows => rows.map(({ zone }) => zone)));

const restoreWithPausedZone = (role: SyncZoneRoleEnum, zoneName: string) =>
    Effect.gen(function* () {
        yield* seedHouseholdLedger(testDb);
        yield* addRestoredTags;

        const restore = startRestore(testDb, role, false);

        restore.context.transport.behavior.participants = participantsFor(ICloudParticipantRole.OWNER, ICloudParticipantRole.PRIVATE_USER);

        return {
            ...restore,
            run: restore.run.pipe(
                Effect.tap(service =>
                    Effect.gen(function* () {
                        const { behavior } = restore.context.transport;

                        behavior.zoneInventory = yield* testDb.$client.unsafe<{ readonly recordName: string; readonly recordType: string }>(
                            `SELECT sync_id AS recordName, record_type AS recordType FROM sync_record WHERE sync_id NOT LIKE 'gone-%'`
                        );
                        yield* service.handleFetchedChanges(fetchedEvent([newerTag(role, zoneName)]));
                    })
                )
            )
        };
    });

describe('cloud-sync/household restore', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('participant restores a backup', it => {
        it.effect('reconciles household rows against the shared zone inventory once the shared fetch ends', () =>
            Effect.gen(function* () {
                const memberDb = yield* Db;

                yield* joinMember(memberDb, new FakeCloudTransport());

                const restore = startRestore(memberDb, SyncZoneRoleEnum.PARTICIPANT, false);

                restore.context.transport.behavior.participants = participantsFor(
                    ICloudParticipantRole.OWNER,
                    ICloudParticipantRole.PRIVATE_USER
                );
                restore.context.transport.behavior.sharedZoneInventory = [];

                yield* restore.context.run(
                    Effect.gen(function* () {
                        const service = yield* restore.run;

                        expect(restore.context.transport.calls.sharedStarted).toEqual([null]);
                        expect(yield* countRows(memberDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(1);

                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        yield* memberDb.$client.unsafe(
                            "INSERT INTO tags(sync_id, sync_zone, title, title_search) VALUES ('restore-local-tag', ?, 'During restore', 'during restore')",
                            [HOUSEHOLD_SYNC_ZONE]
                        );
                        yield* memberDb.$client.unsafe(
                            "UPDATE tags SET title = 'Edited during restore' WHERE sync_id = 'restore-local-tag'"
                        );
                        expect(
                            yield* memberDb.$client.unsafe("SELECT sync_id FROM sync_outbox WHERE sync_id = 'restore-local-tag'")
                        ).toEqual([{ sync_id: 'restore-local-tag' }]);
                        const sentBefore = restore.context.transport.calls.sharedSavedBatches.length;
                        yield* service.drain;
                        expect(restore.context.transport.calls.sharedSavedBatches).toHaveLength(sentBefore);
                        restore.context.transport.behavior.isInventoryFailing = true;
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        expect(yield* countRows(memberDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(1);
                        restore.context.transport.behavior.isInventoryFailing = false;
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        expect(restore.context.transport.calls.sharedSavedBatches.length).toBeGreaterThan(sentBefore);
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    })
                );

                expect(yield* countRows(memberDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(0);
                expect(yield* countRows(memberDb, 'transactions WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(0);
                yield* assertStoredBalancesMatchLedger(memberDb);
            })
        );
    });

    it.effect('keeps the owner restore durable and uploads gated until household inventory retry succeeds', () =>
        Effect.gen(function* () {
            yield* seedHouseholdLedger(testDb);
            const restore = startRestore(testDb, SyncZoneRoleEnum.OWNER);
            restore.context.transport.behavior.participants = participantsFor(
                ICloudParticipantRole.OWNER,
                ICloudParticipantRole.PRIVATE_USER
            );
            restore.context.transport.behavior.failingInventoryZone = HOUSEHOLD_CLOUD_ZONE;
            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                    yield* testDb.$client.unsafe("UPDATE accounts SET title = 'Household edited during restore' WHERE sync_zone = ?", [
                        HOUSEHOLD_SYNC_ZONE
                    ]);
                    expect(
                        (yield* testDb.$client.unsafe('SELECT id FROM sync_outbox WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).length
                    ).toBeGreaterThan(0);
                    const batches = restore.context.transport.calls.savedBatches.length;
                    yield* service.drain;
                    expect(restore.context.transport.calls.savedBatches).toHaveLength(batches);
                    restore.context.transport.behavior.failingInventoryZone = null;
                    yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    yield* service.drain;
                    expect(restore.context.transport.calls.savedBatches.length).toBeGreaterThan(batches);
                })
            );
            yield* assertStoredBalancesMatchLedger(testDb);
        })
    );

    it.effect('turns the owner household into a personal copy when the restored iCloud no longer holds the share', () =>
        Effect.gen(function* () {
            yield* seedHouseholdLedger(testDb);

            const restore = startRestore(testDb, SyncZoneRoleEnum.OWNER);

            restore.context.transport.behavior.participants = [];

            yield* restore.context.run(
                Effect.gen(function* () {
                    const registry = yield* SyncZoneRegistryRepository;

                    yield* restore.run;

                    expect(yield* registry.findByLabel(HOUSEHOLD_SYNC_ZONE)).toBeUndefined();
                })
            );

            expect(yield* countRows(testDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(0);
            expect((yield* readPersonalBalances(testDb)).some(({ title }) => title === 'Household joint')).toBe(true);
            expect(restore.context.transport.calls.deletedZones).toEqual([HOUSEHOLD_CLOUD_ZONE]);
            yield* assertStoredBalancesMatchLedger(testDb);
        })
    );

    it.effect.each(ROLE_ZONE_CASES)(
        'reconciles a paused zone after an upgrade, and the household last: %j',
        ({ role, zoneName, waiting }) =>
            Effect.gen(function* () {
                const restore = yield* restoreWithPausedZone(role, zoneName);
                const { state } = restore.context.store.holder;

                yield* restore.context.run(
                    Effect.gen(function* () {
                        const service = yield* restore.run;

                        yield* finishFetch(service);

                        expect(yield* goneTagZones).toEqual(waiting);
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.UPDATE_REQUIRED);

                        yield* testDb.$client.unsafe(`UPDATE sync_pending SET payload = json_set(payload, '$.schemaVersion', ?)`, [
                            SYNC_RECORD_SCHEMA_VERSION
                        ]);
                        yield* service.stopEngine;
                        yield* service.reconfigure;
                        yield* service.handleFetchedChanges(fetchedEvent([metaWith(state.resolvedLineageId ?? '')]));
                        yield* finishFetch(service);

                        expect(yield* goneTagZones).toEqual([]);
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    })
                );
                yield* assertStoredBalancesMatchLedger(testDb);
            })
    );

    it.effect.each(ROLE_ZONE_CASES)('reconciles before uploading once the newer record is deleted: %j', ({ role, zoneName, waiting }) =>
        Effect.gen(function* () {
            const restore = yield* restoreWithPausedZone(role, zoneName);

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    yield* finishFetch(service);
                    expect(yield* goneTagZones).toEqual(waiting);

                    yield* testDb.$client.unsafe(`UPDATE tags SET title = 'Edited' WHERE sync_id LIKE 'gone-%'`);
                    yield* service.handleFetchedChanges({ ...fetchedEvent(), deletions: [newerTag(role, zoneName)] });
                    yield* finishFetch(service);

                    const { savedBatches, sharedSavedBatches } = restore.context.transport.calls;
                    const uploaded = [...savedBatches, ...sharedSavedBatches].flat().map(({ recordName }) => recordName);

                    expect(yield* goneTagZones).toEqual([]);
                    expect(uploaded).not.toContain('gone-personal');
                    expect(uploaded).not.toContain('gone-household');
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                })
            );
            yield* assertStoredBalancesMatchLedger(testDb);
        })
    );

    it.effect('uploads personal changes without sharing accounts while the household zone is paused', () =>
        Effect.gen(function* () {
            const restore = yield* restoreWithPausedZone(SyncZoneRoleEnum.OWNER, HOUSEHOLD_CLOUD_ZONE);

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;
                    const { id } = yield* new TestSeedService(testDb).account({ title: 'Private' });

                    yield* testDb.$client.unsafe(`UPDATE settings SET household_share_everything = 1`);
                    yield* testDb.$client.unsafe(
                        `INSERT INTO tags (sync_id, sync_zone, title, title_search) VALUES ('new-personal', ?, 'New', 'new'), ('new-household', ?, 'New', 'new')`,
                        [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
                    );
                    yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

                    const uploaded = restore.context.transport.calls.savedBatches.flat().map(({ recordName }) => recordName);

                    expect(uploaded).toContain('new-personal');
                    expect(uploaded).not.toContain('new-household');
                    expect(yield* countRows(testDb, 'accounts WHERE id = ? AND sync_zone = ?', [id, PERSONAL_SYNC_ZONE])).toBe(1);
                })
            );
        })
    );

    it.effect.each(ZONE_CASES)('keeps the ended household in iCloud while a zone is paused: %j', ({ zoneName }) =>
        Effect.gen(function* () {
            const restore = yield* restoreWithPausedZone(SyncZoneRoleEnum.OWNER, zoneName);

            restore.context.transport.behavior.participants = [];

            yield* restore.context.run(
                Effect.gen(function* () {
                    const registry = yield* SyncZoneRegistryRepository;
                    const service = yield* restore.run;

                    yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

                    expect(restore.context.transport.calls.deletedZones).toEqual([]);
                    expect(yield* registry.findByLabel(HOUSEHOLD_SYNC_ZONE)).toBeDefined();
                })
            );
        })
    );
});
