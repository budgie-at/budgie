import {
    CloudSyncEventKindEnum,
    CloudSyncTransport,
    CloudSyncTransportError,
    ICloudAccountStatusEnum,
    ICloudErrorCode,
    ICloudParticipantAcceptanceStatus,
    ICloudParticipantPermission,
    ICloudParticipantRole,
    ICloudShareChange,
    ICloudSyncScope,
    ICloudZoneChangeReason
} from '@budgie/cloud-sync';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import type {
    CloudSyncEventType,
    ICloudFailedDelete,
    ICloudFailedSave,
    ICloudFetchedRecord,
    ICloudRecordId,
    ICloudRecordPayload,
    ICloudSavedRecord,
    ICloudWireValue
} from '@budgie/cloud-sync';

interface StoredRecordInterface {
    readonly recordType: string;
    readonly schemaVersion: number;
    readonly fields: Readonly<Record<string, ICloudWireValue>>;
    readonly version: number;
}

interface ZoneInterface {
    readonly owner: string;
    readonly zoneName: string;
    readonly records: Map<string, StoredRecordInterface>;
    readonly deleted: Map<string, { readonly recordType: string; readonly version: number }>;
    members: Set<string> | null;
}

const MINE = '__defaultOwner__';
const BATCH_SIZE = 100;
const MAX_NAME_LENGTH = 255;
const MAX_WAIT = 20_000;

export class FakeICloud {
    readonly zones = new Map<string, ZoneInterface>();
    readonly hiddenNames = new Set<string>();
    readonly purgedZones = new Set<string>();
    readonly fullAccounts = new Set<string>();
    readonly wrongNames: string[] = [];
    readonly saves: string[] = [];
    isSwitchHeld = false;
    isHidingIds = false;
    isInviteCancelled = false;
    isDeleteHeld = false;
    version = 0;

    find(owner: string, zoneName: string) {
        return this.zones.get(`${owner}|${zoneName}`);
    }

    ensure(owner: string, zoneName: string) {
        const zone = this.find(owner, zoneName) ?? { owner, zoneName, records: new Map(), deleted: new Map(), members: null };

        this.zones.set(`${owner}|${zoneName}`, zone);
        this.purgedZones.delete(`${owner}|${zoneName}`);

        return zone;
    }

    drop(owner: string, zoneName: string) {
        return this.zones.delete(`${owner}|${zoneName}`);
    }

    purge(owner: string, zoneName: string) {
        this.drop(owner, zoneName);
        this.purgedZones.add(`${owner}|${zoneName}`);
    }

    missingCode(owner: string, zoneName: string) {
        return this.purgedZones.has(`${owner}|${zoneName}`) ? ICloudErrorCode.USER_DELETED_ZONE : ICloudErrorCode.ZONE_NOT_FOUND;
    }

    visibleTo(person: string, scope: ICloudSyncScope) {
        return [...this.zones.values()].filter(({ owner, members }) =>
            scope === ICloudSyncScope.PRIVATE ? owner === person : owner !== person && members?.has(person) === true
        );
    }

    reveal() {
        for (const { records } of this.zones.values()) {
            for (const [name, stored] of [...records].filter(([each]) => this.hiddenNames.has(each))) {
                this.version += 1;
                records.set(name, { ...stored, version: this.version });
            }
        }

        this.hiddenNames.clear();
    }

    names(owner: string, zoneName: string) {
        return [...(this.find(owner, zoneName)?.records.keys() ?? [])];
    }
}

const failWith = (code: ICloudErrorCode) => Effect.fail(CloudSyncTransportError.make({ code, message: code }));

const readToken = (state: string | null) => {
    const [version = '0', ...known] = (state ?? '0').split(' ');

    return { version: Number(version), known: new Set(known) };
};

export const makeFakeICloudClient = (cloud: FakeICloud, person: string, beforeCall: Effect.Effect<void>) => {
    const events: CloudSyncEventType[] = [];
    const makeEngine = () => ({
        isRunning: false,
        ...readToken(null),
        saves: new Map<string, ICloudRecordPayload>(),
        deletes: new Map<string, ICloudRecordId>()
    });
    const engines = { [ICloudSyncScope.PRIVATE]: makeEngine(), [ICloudSyncScope.SHARED]: makeEngine() };
    const network = {
        isOffline: false,
        isSendHeld: false,
        isReadFailing: false,
        isAnsweredLate: false,
        isAnsweredAfterStop: false,
        userRecordName: person,
        afterLookup: Effect.void,
        onEvent: (event: CloudSyncEventType) => event
    };
    const emit = (event: CloudSyncEventType) => {
        events.push(network.onEvent(event));
    };
    const seenOwner = (owner: string) => (owner === person ? MINE : owner);
    const realOwner = (owner: string) => (owner === MINE ? person : owner);
    const keyOf = ({ ownerName, zoneName, recordName }: ICloudRecordId) => `${ownerName}|${zoneName}|${recordName}`;
    const idOf = ({ zoneName, ownerName, recordName }: ICloudRecordId) => ({ zoneName, ownerName, recordName });
    const call = <A>(effect: Effect.Effect<A, CloudSyncTransportError>) =>
        beforeCall.pipe(
            Effect.andThen(Effect.suspend(() => (network.isOffline ? failWith(ICloudErrorCode.NETWORK_UNAVAILABLE) : Effect.void))),
            Effect.andThen(effect)
        );
    const run = <A>(body: () => A) => call(Effect.sync(body));
    const findZone = (scope: ICloudSyncScope, zoneName: string) =>
        cloud.visibleTo(person, scope).find(zone => zone.zoneName === zoneName && !(cloud.isSwitchHeld && zoneName === 'switch-v3'));
    const findAnyZone = (zoneName: string) => findZone(ICloudSyncScope.PRIVATE, zoneName) ?? findZone(ICloudSyncScope.SHARED, zoneName);

    const toFetched = (zone: ZoneInterface, recordName: string, stored: StoredRecordInterface): ICloudFetchedRecord => ({
        zoneName: zone.zoneName,
        ownerName: seenOwner(zone.owner),
        recordName,
        recordType: stored.recordType,
        systemFields: `tag-${stored.version}`,
        schemaVersion: stored.schemaVersion,
        encryptedFields: stored.fields
    });

    const emitState = (scope: ICloudSyncScope) => {
        const { version, known } = engines[scope];

        emit({
            kind: CloudSyncEventKindEnum.STATE_SERIALIZATION,
            event: { scope, stateSerialization: [version, ...known].join(' ') }
        });
    };

    const fetchChanges = (scope: ICloudSyncScope) => {
        const engine = engines[scope];
        const zones = cloud.visibleTo(person, scope);
        const names = new Set(zones.map(({ owner, zoneName }) => `${owner}|${zoneName}`));
        const lost = [...engine.known].filter(name => !names.has(name));
        const isChanged = ({ version }: { readonly version: number }, key: string) => version > engine.version || !engine.known.has(key);
        const changes = zones.flatMap(zone => {
            const key = `${zone.owner}|${zone.zoneName}`;

            return [
                ...[...zone.records]
                    .filter(([name, stored]) => isChanged(stored, key) && !cloud.hiddenNames.has(name))
                    .map(([name, stored]) => ({ records: [toFetched(zone, name, stored)], deletions: [] })),
                ...[...zone.deleted]
                    .filter(([, stored]) => engine.known.has(key) && stored.version > engine.version)
                    .map(([recordName, { recordType }]) => ({
                        records: [],
                        deletions: [{ zoneName: zone.zoneName, ownerName: seenOwner(zone.owner), recordName, recordType }]
                    }))
            ];
        });

        emit({ kind: CloudSyncEventKindEnum.WILL_FETCH, event: { scope } });

        if (isNotEmptyArray(lost)) {
            emit({
                kind: CloudSyncEventKindEnum.ZONE_CHANGE,
                event: {
                    scope,
                    modified: [],
                    deleted: lost.map(name => {
                        const [owner = '', zoneName = ''] = name.split('|');
                        const reason =
                            scope === ICloudSyncScope.PRIVATE ? ICloudZoneChangeReason.DELETED : ICloudZoneChangeReason.ACCESS_LOST;

                        return { zoneName, ownerName: seenOwner(owner), reason };
                    })
                }
            });
        }

        for (let index = 0; index < changes.length; index += BATCH_SIZE) {
            const batch = changes.slice(index, index + BATCH_SIZE);

            emit({
                kind: CloudSyncEventKindEnum.FETCHED_CHANGES,
                event: {
                    scope,
                    records: batch.flatMap(({ records }) => records),
                    deletions: batch.flatMap(({ deletions }) => deletions),
                    changedShares: []
                }
            });
        }

        engine.version = cloud.version;
        engine.known = names;
        emitState(scope);
        emit({ kind: CloudSyncEventKindEnum.DID_FETCH, event: { scope } });
    };

    const saveOne = (scope: ICloudSyncScope, payload: ICloudRecordPayload): ICloudSavedRecord | ICloudFailedSave => {
        const zone = cloud
            .visibleTo(person, scope)
            .find(each => each.owner === realOwner(payload.ownerName) && each.zoneName === payload.zoneName);
        const stored = zone?.records.get(payload.recordName);
        const fail = (code: ICloudErrorCode, serverRecord: ICloudFetchedRecord | null = null) => ({
            ...idOf(payload),
            recordType: payload.recordType,
            isRetried: false,
            code,
            message: code,
            serverRecord
        });

        if (!isDefined(zone)) {
            return fail(cloud.missingCode(realOwner(payload.ownerName), payload.zoneName));
        }

        if (payload.recordName.startsWith('_') || payload.recordName.length > MAX_NAME_LENGTH) {
            cloud.wrongNames.push(payload.recordName);

            return fail(ICloudErrorCode.INVALID_ARGUMENTS);
        }

        if (cloud.fullAccounts.has(zone.owner)) {
            return fail(ICloudErrorCode.QUOTA_EXCEEDED);
        }

        if (!isDefined(stored) && isNotEmptyString(payload.systemFields)) {
            return fail(ICloudErrorCode.UNKNOWN_ITEM);
        }

        if (isDefined(stored) && payload.systemFields !== `tag-${stored.version}`) {
            return fail(ICloudErrorCode.SERVER_RECORD_CHANGED, toFetched(zone, payload.recordName, stored));
        }

        const fields = Object.entries({ ...stored?.fields, ...payload.encryptedFields }).flatMap(([name, value]) =>
            isDefined(value) ? [[name, value] as const] : []
        );

        cloud.version += 1;
        cloud.saves.push(`${person} ${zone.zoneName} ${payload.recordName}`);
        zone.deleted.delete(payload.recordName);
        zone.records.set(payload.recordName, {
            recordType: payload.recordType,
            schemaVersion: payload.schemaVersion,
            fields: Object.fromEntries(fields),
            version: cloud.version
        });

        return { ...idOf(payload), recordType: payload.recordType, systemFields: `tag-${cloud.version}` };
    };

    const deleteOne = (scope: ICloudSyncScope, id: ICloudRecordId): ICloudRecordId | ICloudFailedDelete => {
        const zone = cloud.visibleTo(person, scope).find(each => each.owner === realOwner(id.ownerName) && each.zoneName === id.zoneName);
        const stored = zone?.records.get(id.recordName);

        if (!isDefined(zone) || !isDefined(stored)) {
            const code = isDefined(zone) ? ICloudErrorCode.UNKNOWN_ITEM : cloud.missingCode(realOwner(id.ownerName), id.zoneName);

            return { ...idOf(id), isRetried: false, code, message: code };
        }

        cloud.version += 1;
        zone.records.delete(id.recordName);
        zone.deleted.set(id.recordName, { recordType: stored.recordType, version: cloud.version });

        return idOf(id);
    };

    const sendChanges = (scope: ICloudSyncScope) => {
        const engine = engines[scope];

        while (!network.isSendHeld && engine.saves.size + engine.deletes.size > 0) {
            const saves = [...engine.saves.values()].slice(0, BATCH_SIZE);
            const deletes = [...engine.deletes.values()].slice(0, BATCH_SIZE - saves.length);
            const saved = saves.map(payload => saveOne(scope, payload));
            const deleted = deletes.map(id => deleteOne(scope, id));

            saves.forEach(payload => engine.saves.delete(keyOf(payload)));
            deletes.forEach(id => engine.deletes.delete(keyOf(id)));
            emit({
                kind: CloudSyncEventKindEnum.SENT_CHANGES,
                event: {
                    scope,
                    savedRecords: saved.flatMap(result => ('systemFields' in result ? [result] : [])),
                    failedSaves: saved.flatMap(result => ('code' in result ? [result] : [])),
                    deletedRecords: deleted.flatMap(result => ('code' in result ? [] : [result])),
                    failedDeletes: deleted.flatMap(result => ('code' in result ? [result] : []))
                }
            });
            emitState(scope);
        }
    };

    const waitForHandlers = Effect.gen(function* () {
        for (let turn = 0; turn < MAX_WAIT && isNotEmptyArray(events); turn += 1) {
            yield* Effect.yieldNow;
        }
    });

    const lateSaves: ICloudRecordPayload[] = [];
    const layer = Layer.succeed(CloudSyncTransport, {
        events: Stream.empty,
        getAccountStatus: run(() => ({ status: ICloudAccountStatusEnum.AVAILABLE, userRecordName: network.userRecordName })),
        startSync: (scope, state) =>
            run(() => {
                engines[scope] = { ...makeEngine(), ...readToken(state), isRunning: true };
            }),
        stopSync: scope =>
            run(() => {
                lateSaves.push(...(network.isAnsweredAfterStop ? engines[scope].saves.values() : []));
                engines[scope] = makeEngine();
            }),
        syncNow: start => {
            const { scope } = start;

            return beforeCall.pipe(
                Effect.andThen(
                    Effect.suspend(() => {
                        if (!engines[scope].isRunning) {
                            return failWith(ICloudErrorCode.SYNC_NOT_STARTED);
                        }

                        if (network.isOffline) {
                            emit({ kind: CloudSyncEventKindEnum.WILL_FETCH, event: { scope } });
                            emit({ kind: CloudSyncEventKindEnum.DID_FETCH, event: { scope } });

                            return failWith(ICloudErrorCode.NETWORK_UNAVAILABLE);
                        }

                        fetchChanges(scope);

                        return network.isAnsweredLate ? waitForHandlers : Effect.void;
                    })
                ),
                Effect.andThen(
                    Effect.sync(() => {
                        sendChanges(scope);
                        emit({ kind: CloudSyncEventKindEnum.SYNC_FINISHED, event: start });
                    })
                )
            );
        },
        ensureZone: (_scope, zoneName) =>
            call(
                Effect.suspend(() => {
                    if (cloud.isSwitchHeld && zoneName === 'switch-v3') {
                        return failWith(ICloudErrorCode.SERVICE_BUSY);
                    }

                    return Effect.sync(() => void cloud.ensure(person, zoneName));
                })
            ),
        deleteZone: (_scope, zoneName) =>
            call(
                Effect.suspend(() => {
                    if (cloud.isDeleteHeld) {
                        return failWith(ICloudErrorCode.SERVICE_BUSY);
                    }

                    return cloud.drop(person, zoneName) ? Effect.void : failWith(cloud.missingCode(person, zoneName));
                })
            ),
        fetchRecord: (scope, zoneName, recordName) =>
            call(
                Effect.suspend(() => {
                    const zone = findZone(scope, zoneName);
                    const stored = cloud.hiddenNames.has(recordName) ? void 0 : zone?.records.get(recordName);

                    if (network.isReadFailing) {
                        return failWith(ICloudErrorCode.SERVICE_BUSY);
                    }

                    if (cloud.purgedZones.has(`${person}|${zoneName}`)) {
                        return failWith(ICloudErrorCode.USER_DELETED_ZONE);
                    }

                    return Effect.succeed(isDefined(zone) && isDefined(stored) ? toFetched(zone, recordName, stored) : null);
                })
            ).pipe(Effect.tap(() => network.afterLookup)),
        fetchZoneInventory: (scope, zoneName) =>
            call(
                Effect.suspend(() => {
                    const zone = findZone(scope, zoneName);

                    return isDefined(zone)
                        ? Effect.succeed([...zone.records].map(([recordName, { recordType }]) => ({ recordName, recordType })))
                        : failWith(cloud.missingCode(person, zoneName));
                })
            ),
        addPendingSaves: (scope, records) =>
            run(() => {
                for (const record of records) {
                    engines[scope].saves.set(keyOf(record), record);
                    engines[scope].deletes.delete(keyOf(record));
                }
            }),
        addPendingDeletes: (scope, recordIds) =>
            run(() => {
                for (const id of recordIds) {
                    engines[scope].deletes.set(keyOf(id), id);
                    engines[scope].saves.delete(keyOf(id));
                }
            }),
        createHouseholdShare: zoneName =>
            run(() => {
                const zone = cloud.ensure(person, zoneName);

                if (!cloud.isInviteCancelled) {
                    zone.members ??= new Set([person]);
                    emit({ kind: CloudSyncEventKindEnum.SHARE_CHANGED, event: { zoneName, change: ICloudShareChange.SAVED } });
                }
            }),
        getShareParticipants: zoneName =>
            call(
                Effect.suspend(() => {
                    const zone = findAnyZone(zoneName);

                    return isDefined(zone)
                        ? Effect.succeed(
                              [...(zone.members ?? [])].map(participantId => ({
                                  participantId: cloud.isHidingIds ? `mail:${participantId}` : participantId,
                                  displayName: participantId,
                                  role: participantId === zone.owner ? ICloudParticipantRole.OWNER : ICloudParticipantRole.PRIVATE_USER,
                                  acceptanceStatus: ICloudParticipantAcceptanceStatus.ACCEPTED,
                                  permission: ICloudParticipantPermission.READ_WRITE,
                                  isCurrentUser: participantId === person
                              }))
                          )
                        : failWith(ICloudErrorCode.ZONE_NOT_FOUND);
                })
            ),
        findOwnedHousehold: zoneName =>
            run(() =>
                isDefined(findZone(ICloudSyncScope.PRIVATE, zoneName)?.members) ? { zoneName, shareRecordName: 'cloudkit.zoneshare' } : null
            ).pipe(Effect.tap(() => network.afterLookup)),
        findJoinedHousehold: zoneName =>
            run(() => {
                const zone = findZone(ICloudSyncScope.SHARED, zoneName);

                return isDefined(zone) ? { zoneName, ownerName: zone.owner, ownerDisplayName: zone.owner } : null;
            }),
        stopSharing: zoneName =>
            run(() => {
                const zone = findZone(ICloudSyncScope.PRIVATE, zoneName);

                if (isDefined(zone)) {
                    zone.members = null;
                }
            }),
        leaveShare: zoneName =>
            call(
                Effect.suspend(() =>
                    findZone(ICloudSyncScope.SHARED, zoneName)?.members?.delete(person) === true
                        ? Effect.void
                        : failWith(ICloudErrorCode.ZONE_NOT_FOUND)
                )
            ),
        removeParticipant: (zoneName, participantId) =>
            run(() => void findZone(ICloudSyncScope.PRIVATE, zoneName)?.members?.delete(participantId))
    });

    return {
        events,
        layer,
        network,
        fetch: Effect.sync(() => {
            fetchChanges(ICloudSyncScope.PRIVATE);
        }),
        answerLateSaves: Effect.sync(() => {
            const savedRecords = lateSaves
                .splice(0)
                .map(payload => saveOne(ICloudSyncScope.PRIVATE, payload))
                .flatMap(result => ('systemFields' in result ? [result] : []));

            emit({
                kind: CloudSyncEventKindEnum.SENT_CHANGES,
                event: { scope: ICloudSyncScope.PRIVATE, savedRecords, failedSaves: [], deletedRecords: [], failedDeletes: [] }
            });
        }),
        listPendingSaves: () => [...engines[ICloudSyncScope.PRIVATE].saves.values()].map(({ recordName }) => recordName),
        sendPending: Effect.sync(() => {
            for (const scope of [ICloudSyncScope.PRIVATE, ICloudSyncScope.SHARED]) {
                if (engines[scope].isRunning && !network.isOffline) {
                    sendChanges(scope);
                }
            }

            return !isEmptyArray(events);
        })
    };
};
