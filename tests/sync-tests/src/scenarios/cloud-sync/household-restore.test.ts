import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { cloudSyncStatusAtom } from '@app/cloud-sync/constant/cloud-sync-status-atom.constant';
import { TestSeedService, assertStoredBalancesMatchLedger, makeTestDbLayer } from '@budgie-at/test-kit';
import {
    CloudSyncRestorePhaseEnum,
    CloudSyncStatusEnum,
    ICloudErrorCode,
    ICloudParticipantRole,
    ICloudSyncScope,
    ICloudZoneChangeReason,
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
import * as Exit from 'effect/Exit';
import * as Schema from 'effect/Schema';

import {
    FakeCloudTransport,
    testDb,
    countRows,
    HOUSEHOLD_CLOUD_ZONE,
    joinMember,
    OPERATED_AT,
    OWNER_RECORD_NAME,
    participantsFor,
    pushHouseholdZone,
    readPersonalBalances,
    refreshAllBalances,
    seedHouseholdLedger,
    failedSaveOf,
    fetchedEvent,
    makeSyncServiceContext,
    metaWith,
    sentEvent,
    syncService
} from '../../harness';
import { openRecord } from '../../harness/cloud/merge-records';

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

const ACCOUNT_RECORD_SCHEMA = Schema.fromJsonString(
    Schema.Struct({
        recordName: Schema.String,
        encryptedFields: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]))
    })
);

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

const deletedHousehold = (role: SyncZoneRoleEnum) => ({
    scope: role === SyncZoneRoleEnum.OWNER ? ICloudSyncScope.PRIVATE : ICloudSyncScope.SHARED,
    deleted: [
        {
            zoneName: HOUSEHOLD_CLOUD_ZONE,
            ownerName: role === SyncZoneRoleEnum.OWNER ? '__defaultOwner__' : OWNER_RECORD_NAME,
            reason: ICloudZoneChangeReason.DELETED
        }
    ],
    modified: []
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

const addTag = (syncId: string, syncZone: string) =>
    testDb.$client.unsafe(`INSERT INTO tags (sync_id, sync_zone, title, title_search) VALUES (?, ?, ?, ?)`, [
        syncId,
        syncZone,
        syncId,
        syncId
    ]);

const conflictOf = (payload: ReturnType<typeof newerTag>, schemaVersion: number) =>
    sentEvent({
        failedSaves: [
            {
                ...failedSaveOf(payload, ICloudErrorCode.SERVER_RECORD_CHANGED, 'changed', null),
                serverRecord: { ...payload, schemaVersion, encryptedFields: { title: 'Newer' } }
            }
        ]
    });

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

const restartEngine = (service: SyncServiceType) =>
    Effect.gen(function* () {
        const identity = yield* SyncIdentityRepository;

        yield* service.stopEngine;
        yield* service.reconfigure;
        yield* service.handleFetchedChanges(fetchedEvent([metaWith(yield* identity.ensureLineageId())]));
        yield* finishFetch(service);
    });

const uploadedNames = ({ savedBatches, sharedSavedBatches }: ReturnType<typeof startRestore>['context']['transport']['calls']) =>
    [...savedBatches, ...sharedSavedBatches].flat().map(({ recordName }) => recordName);

const finishRestoreAfterRestart = <E>(
    { role, zoneName, waiting }: (typeof ROLE_ZONE_CASES)[number],
    endPause: (service: SyncServiceType) => Effect.Effect<void, E, Db>
) =>
    Effect.gen(function* () {
        const restore = yield* restoreWithPausedZone(role, zoneName);

        yield* restore.context.run(
            Effect.gen(function* () {
                const service = yield* restore.run;

                yield* finishFetch(service);
                expect(yield* goneTagZones).toEqual(waiting);

                yield* endPause(service);
                expect(yield* goneTagZones).toEqual(waiting);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.UPDATE_REQUIRED);
                expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);

                yield* restartEngine(service);
                expect(yield* goneTagZones).toEqual([]);
                expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                expect(uploadedNames(restore.context.transport.calls).filter(name => name.startsWith('gone-'))).toEqual([]);
            })
        );
        yield* assertStoredBalancesMatchLedger(testDb);
    });

const readAccountRecord = testDb.$client
    .unsafe<{ readonly payload: string }>(`SELECT payload FROM sync_record WHERE record_type = 'Account'`)
    .pipe(
        Effect.flatMap(([{ payload }]) => Schema.decodeEffect(ACCOUNT_RECORD_SCHEMA)(payload)),
        Effect.orDie,
        Effect.map(record => ({ ...metaWith(''), ...record, recordType: 'Account', schemaVersion: SYNC_RECORD_SCHEMA_VERSION }))
    );

const seedConfirmedHousehold = Effect.gen(function* () {
    const { account } = yield* seedHouseholdLedger(testDb);
    const cloud = new FakeCloudTransport();

    yield* pushHouseholdZone(testDb, cloud);
    expect(cloud.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(account.syncId);

    return { account, cloud };
});

const restoreUnsharedAccount = (role: SyncZoneRoleEnum) =>
    Effect.gen(function* () {
        const { account } = yield* seedConfirmedHousehold;
        const record = yield* readAccountRecord;

        yield* new TestSeedService(testDb).manualExpense({
            accountId: account.id,
            amount: 3_000_000,
            operatedAt: OPERATED_AT,
            title: 'Local only'
        });
        yield* refreshAllBalances(testDb);

        const restore = startRestore(testDb, role, false);

        restore.context.transport.behavior.participants = participantsFor(ICloudParticipantRole.OWNER, ICloudParticipantRole.PRIVATE_USER);
        restore.context.transport.behavior.sharedZoneInventory = [];

        return {
            ...restore,
            unshared: { ...record, encryptedFields: { ...record.encryptedFields, movedFrom: HOUSEHOLD_SYNC_ZONE } }
        };
    });

const expectUnsharedAccountKept = Effect.gen(function* () {
    expect(yield* countRows(testDb, `accounts WHERE title = 'Household joint' AND sync_zone = ?`, [PERSONAL_SYNC_ZONE])).toBe(1);
    expect(yield* countRows(testDb, `transactions WHERE title = 'Local only'`)).toBe(1);
    yield* assertStoredBalancesMatchLedger(testDb);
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
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        expect(yield* countRows(memberDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(1);

                        const sharedSyncs = () =>
                            restore.context.transport.calls.syncedScopes.filter(scope => scope === ICloudSyncScope.SHARED).length;

                        yield* Effect.yieldNow;
                        const syncsBefore = sharedSyncs();

                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        yield* Effect.yieldNow;
                        expect(sharedSyncs()).toBe(syncsBefore + 1);

                        restore.context.transport.behavior.isInventoryFailing = true;
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        expect(yield* countRows(memberDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(1);
                        expect(restore.context.transport.calls.sharedSavedBatches).toHaveLength(sentBefore);
                        restore.context.transport.behavior.isInventoryFailing = false;
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                        expect(restore.context.transport.calls.sharedSavedBatches.length).toBeGreaterThan(sentBefore);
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
            const { account, cloud } = yield* seedConfirmedHousehold;
            const restore = startRestore(testDb, SyncZoneRoleEnum.OWNER);
            restore.context.transport.behavior.sharedZoneInventory = cloud
                .pull('inventory')
                .flatMap(batch => batch.records.map(openRecord));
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
                    const uploads = restore.context.transport.calls.savedBatches.slice(batches).flat();

                    expect(
                        uploads.find(record => record.recordName === account.syncId && record.zoneName === HOUSEHOLD_CLOUD_ZONE)
                    ).toMatchObject({
                        recordType: 'Account',
                        encryptedFields: { title: 'Household edited during restore' }
                    });
                })
            );
            yield* assertStoredBalancesMatchLedger(testDb);
        })
    );

    it.effect('turns the owner household into a personal copy when the restored iCloud no longer holds the share', () =>
        Effect.gen(function* () {
            yield* seedConfirmedHousehold;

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

    it.effect.each(ROLE_ZONE_CASES)('reconciles a paused zone after an upgrade, and the household last: %j', zoneCase =>
        finishRestoreAfterRestart(zoneCase, () =>
            testDb.$client
                .unsafe(`UPDATE sync_pending SET payload = json_set(payload, '$.schemaVersion', ?)`, [SYNC_RECORD_SCHEMA_VERSION])
                .pipe(Effect.asVoid)
        )
    );

    it.effect.each(ROLE_ZONE_CASES)('waits for the next start once the newer record is deleted, without uploading: %j', zoneCase =>
        finishRestoreAfterRestart(zoneCase, service =>
            Effect.gen(function* () {
                yield* testDb.$client.unsafe(`UPDATE tags SET title = 'Edited' WHERE sync_id LIKE 'gone-%'`);
                yield* service.handleFetchedChanges({ ...fetchedEvent(), deletions: [newerTag(zoneCase.role, zoneCase.zoneName)] });
                yield* finishFetch(service);
            })
        )
    );

    it.effect.each(
        [SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT].flatMap(role => [
            { role, paused: ['Personal'] },
            { role, paused: [HOUSEHOLD_CLOUD_ZONE, 'Personal'] }
        ])
    )('keeps a held unshared account when each pause ends: %j', ({ role, paused }) =>
        Effect.gen(function* () {
            const restore = yield* restoreUnsharedAccount(role);
            const { recordName, recordType } = restore.unshared;

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    restore.context.transport.behavior.zoneInventory = [restore.unshared];
                    yield* service.handleFetchedChanges(fetchedEvent(paused.map(zoneName => newerTag(role, zoneName))));
                    yield* service.handleFetchedChanges({
                        ...fetchedEvent([restore.unshared]),
                        deletions: paused.length > 1 ? [{ ...newerTag(role, HOUSEHOLD_CLOUD_ZONE), recordName, recordType }] : []
                    });
                    yield* finishFetch(service);

                    for (const zoneName of paused) {
                        yield* service.handleFetchedChanges({ ...fetchedEvent(), deletions: [newerTag(role, zoneName)] });
                        yield* finishFetch(service);
                    }

                    yield* restartEngine(service);
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                })
            );
            yield* expectUnsharedAccountKept;
        })
    );

    it.effect.each(
        [SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT].flatMap(role => [
            { role, isHouseholdEnded: false },
            { role, isHouseholdEnded: true }
        ])
    )('does not upload an edited row whose deletion is held once the pause ends: %j', ({ role, isHouseholdEnded }) =>
        Effect.gen(function* () {
            const newer = newerTag(role, 'Personal');
            const restore = yield* restoreWithPausedZone(role, HOUSEHOLD_CLOUD_ZONE);
            const { behavior } = restore.context.transport;

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    behavior.zoneInventory = [...behavior.zoneInventory, { recordName: 'gone-personal', recordType: 'Tag' }];
                    yield* finishFetch(service);
                    yield* service.handleFetchedChanges(fetchedEvent([newer]));
                    yield* service.handleFetchedChanges({ ...fetchedEvent(), deletions: [{ ...newer, recordName: 'gone-personal' }] });
                    yield* testDb.$client.unsafe(`UPDATE tags SET title = 'Edited' WHERE sync_id = 'gone-personal'`);
                    yield* service.handleFetchedChanges({ ...fetchedEvent(), deletions: [newer] });

                    if (isHouseholdEnded) {
                        yield* service.handleZoneChange(deletedHousehold(role));
                    }

                    yield* finishFetch(service);
                    expect(yield* countRows(testDb, `tags WHERE sync_id = 'gone-personal'`)).toBe(1);

                    yield* restartEngine(service);
                    expect(yield* countRows(testDb, `tags WHERE sync_id = 'gone-personal'`)).toBe(0);
                    expect(uploadedNames(restore.context.transport.calls)).not.toContain('gone-personal');
                })
            );
        })
    );

    it.effect('holds uploads of a zone paused by an upload conflict, also after a restart', () =>
        Effect.gen(function* () {
            const newer = newerTag(SyncZoneRoleEnum.OWNER, 'Personal');
            const restore = yield* restoreWithPausedZone(SyncZoneRoleEnum.OWNER, HOUSEHOLD_CLOUD_ZONE);

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    yield* finishFetch(service);
                    yield* service.handleZoneChange(deletedHousehold(SyncZoneRoleEnum.OWNER));
                    yield* service.handleFetchedChanges(fetchedEvent());
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.UPDATE_REQUIRED);
                    yield* service.handleSentChanges(conflictOf(newer, newer.schemaVersion));
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.UPDATE_REQUIRED);
                    yield* addTag('new-personal', PERSONAL_SYNC_ZONE);
                    yield* service.drain;
                    expect(uploadedNames(restore.context.transport.calls)).not.toContain('new-personal');

                    yield* restartEngine(service);
                    expect(uploadedNames(restore.context.transport.calls)).not.toContain('new-personal');
                })
            );
        })
    );

    it.effect('keeps an unshared account when an upload conflict ends the pause', () =>
        Effect.gen(function* () {
            const restore = yield* restoreUnsharedAccount(SyncZoneRoleEnum.PARTICIPANT);
            const newer = newerTag(SyncZoneRoleEnum.PARTICIPANT, 'Personal');

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                    restore.context.transport.behavior.zoneInventory = [restore.unshared];
                    yield* service.handleFetchedChanges(fetchedEvent([newer, restore.unshared]));
                    yield* service.handleSentChanges(conflictOf(newer, SYNC_RECORD_SCHEMA_VERSION));
                    yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);

                    yield* restartEngine(service);
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                })
            );
            yield* expectUnsharedAccountKept;
        })
    );

    it.effect('keeps an unshared account when the shared fetch ends before the personal one', () =>
        Effect.gen(function* () {
            const restore = yield* restoreUnsharedAccount(SyncZoneRoleEnum.PARTICIPANT);

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                    yield* service.handleFetchedChanges(fetchedEvent([restore.unshared]));
                    yield* finishFetch(service);

                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                })
            );
            yield* expectUnsharedAccountKept;
        })
    );

    it.effect('does not upload an account whose move to the paused household is held', () =>
        Effect.gen(function* () {
            const restore = yield* restoreUnsharedAccount(SyncZoneRoleEnum.OWNER);

            yield* new TestSeedService(testDb).account({ title: 'Private' });
            yield* testDb.$client.unsafe(`UPDATE accounts SET sync_id = 'moved-account' WHERE title = 'Private'`);
            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    yield* service.handleFetchedChanges(fetchedEvent([newerTag(SyncZoneRoleEnum.OWNER, HOUSEHOLD_CLOUD_ZONE)]));
                    yield* service.handleFetchedChanges(
                        fetchedEvent([
                            {
                                ...restore.unshared,
                                recordName: 'moved-account',
                                encryptedFields: {
                                    ...restore.unshared.encryptedFields,
                                    movedFrom: PERSONAL_SYNC_ZONE,
                                    movedTo: HOUSEHOLD_SYNC_ZONE,
                                    deletedAt: 1_790_000_000_000
                                }
                            }
                        ])
                    );
                    expect(yield* countRows(testDb, `sync_pending WHERE sync_id = 'moved-account'`)).toBe(1);
                    yield* testDb.$client.unsafe(`UPDATE accounts SET title = 'Edited' WHERE sync_id = 'moved-account'`);
                    expect(yield* countRows(testDb, `sync_outbox WHERE sync_id = 'moved-account'`)).toBe(1);
                    yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

                    expect(uploadedNames(restore.context.transport.calls)).not.toContain('moved-account');
                })
            );
        })
    );

    it.effect.each([SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT])(
        'finishes the restore when a paused household ends, and uploads a new one: %s',
        role =>
            Effect.gen(function* () {
                const restore = yield* restoreWithPausedZone(role, HOUSEHOLD_CLOUD_ZONE);

                yield* restore.context.run(
                    Effect.gen(function* () {
                        const service = yield* restore.run;

                        yield* finishFetch(service);
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);

                        yield* service.handleZoneChange(deletedHousehold(role));
                        expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);

                        restore.context.transport.behavior.ownedHousehold = {
                            zoneName: HOUSEHOLD_CLOUD_ZONE,
                            shareRecordName: 'cloudkit.zoneshare'
                        };
                        yield* service.discoverHousehold;
                        yield* addTag('next-household', HOUSEHOLD_SYNC_ZONE);
                        yield* service.drain;
                        expect(uploadedNames(restore.context.transport.calls)).toContain('next-household');
                    })
                );
            })
    );

    it.effect('keeps a paused household on hold when ending it fails', () =>
        Effect.gen(function* () {
            const { context, run } = yield* restoreWithPausedZone(SyncZoneRoleEnum.OWNER, HOUSEHOLD_CLOUD_ZONE);

            context.store.holder.state = { ...context.store.holder.state, restorePhase: CloudSyncRestorePhaseEnum.NONE };
            yield* context.run(
                Effect.gen(function* () {
                    const service = yield* run;

                    yield* testDb.$client.unsafe(
                        `CREATE TRIGGER fail_cleanup BEFORE DELETE ON sync_pending BEGIN SELECT RAISE(ABORT, 'cleanup failed'); END`
                    );
                    expect(Exit.isFailure(yield* Effect.exit(service.handleZoneChange(deletedHousehold(SyncZoneRoleEnum.OWNER))))).toBe(
                        true
                    );
                    yield* testDb.$client.unsafe(`DROP TRIGGER fail_cleanup`);
                    yield* addTag('new-household', HOUSEHOLD_SYNC_ZONE);
                    yield* service.drain;
                    expect(uploadedNames(context.transport.calls)).not.toContain('new-household');
                })
            );
        })
    );

    it.effect('keeps the restore unfinished when both zones are deleted at once', () =>
        Effect.gen(function* () {
            const restore = yield* restoreWithPausedZone(SyncZoneRoleEnum.OWNER, 'Personal');
            const household = deletedHousehold(SyncZoneRoleEnum.OWNER);

            yield* restore.context.run(
                Effect.gen(function* () {
                    const service = yield* restore.run;

                    yield* service.handleZoneChange({
                        ...household,
                        deleted: [...household.deleted.map(zone => ({ ...zone, zoneName: 'Personal' })), ...household.deleted]
                    });
                    expect(restore.context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                })
            );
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
                    yield* addTag('new-personal', PERSONAL_SYNC_ZONE);
                    yield* addTag('new-household', HOUSEHOLD_SYNC_ZONE);
                    yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

                    const uploaded = uploadedNames(restore.context.transport.calls);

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
