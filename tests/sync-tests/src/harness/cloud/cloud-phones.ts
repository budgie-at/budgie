import { PORTABLE_COPY_STATEMENTS } from '@app/@generic/drizzle/constant/portable-copy-statements.constant';
import { IMPORTED_CLOUD_SYNC_STATE } from '@app/cloud-sync/constant/imported-cloud-sync-state.constant';
import {
    CloudSyncEventKindEnum,
    CloudSyncHost,
    CloudSyncSafetyCopy,
    CloudSyncStateStore,
    ICloudSyncScope,
    ICloudZoneChangeReason
} from '@budgie/cloud-sync';
import { Db } from '@budgie/contracts';
import { expect } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as PubSub from 'effect/PubSub';
import * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { FakeICloud, makeFakeICloudClient } from './fake-icloud';
import { openOwnDevices } from './own-devices';
import { LIVE } from './own-program-checks';
import { makeFakeAutomation, makeFakeStateStore, makeSyncServiceLayer, syncService } from './sync-service-harness';

import type { OwnDevice } from './own-devices';
import type { SyncServiceType } from './sync-service-harness';
import type { CloudSyncEventType, CloudSyncStatusInterface } from '@budgie/cloud-sync';

export const BALANCES = `SELECT json_array(a.title, b.amount) AS value FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id
    WHERE a.sync_zone = 'personal' ORDER BY 1`;

export type CloudPhone = Effect.Success<ReturnType<typeof openCloudPhone>>;

const MAX_TURNS = 5000;
const YIELDS = 30;

const openCloudPhone = Effect.fnUntraced(function* (cloud: FakeICloud, device: OwnDevice) {
    const person = `_${device.person}`;
    const store = makeFakeStateStore();
    const foreground = yield* PubSub.unbounded<boolean>();
    const statuses: CloudSyncStatusInterface[] = [];
    const failures: string[] = [];
    const calls = { count: 0, crashAt: Number.MAX_SAFE_INTEGER, isDead: false, safetyCopies: 0, isCopyFailing: false };

    const beforeCall = Effect.suspend(() => {
        calls.count += 1;
        calls.isDead ||= calls.count >= calls.crashAt;

        return calls.isDead ? Effect.die('crash') : Effect.void;
    });
    const copy = beforeCall.pipe(
        Effect.andThen(Effect.suspend(() => (calls.isCopyFailing ? Effect.die('no space') : Effect.void))),
        Effect.andThen(
            Effect.sync(() => {
                calls.safetyCopies += 1;
            })
        )
    );
    const host = Layer.succeed(CloudSyncHost, {
        deviceName: device.name,
        withAsyncSql: effect => effect,
        isForeground: Effect.succeed(false),
        foregroundChanges: Stream.fromPubSub(foreground),
        publishStatus: status => Effect.sync(() => void statuses.push(status)),
        publishHousehold: () => Effect.void,
        publishHouseholdOwnerName: () => Effect.void,
        publishJoin: () => Effect.void,
        bumpHouseholdRefresh: Effect.void,
        bumpAccountRefresh: Effect.void,
        notifyJoinFailed: Effect.void
    });
    const storeLayer = Layer.effect(
        CloudSyncStateStore,
        Effect.map(CloudSyncStateStore, inner => ({
            read: inner.read,
            clear: Effect.andThen(beforeCall, inner.clear),
            update: patch => Effect.andThen(beforeCall, inner.update(patch))
        }))
    ).pipe(Layer.provide(store.layer));
    const safetyLayer = Layer.succeed(CloudSyncSafetyCopy, { create: copy, createForSwitch: copy });

    const launch = Effect.gen(function* () {
        const client = makeFakeICloudClient(cloud, person, beforeCall);
        const scope = yield* Scope.make();
        const layer = makeSyncServiceLayer({
            ports: Layer.mergeAll(client.layer, storeLayer, safetyLayer, makeFakeAutomation().layer),
            host,
            installId: device.name
        });
        const services = yield* Layer.buildWithMemoMap(layer, Layer.makeMemoMapUnsafe(), scope).pipe(
            Effect.provideService(Db, device.database)
        );
        const provide = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof layer> | Db>) =>
            effect.pipe(Effect.provideContext(services), Effect.provideService(Db, device.database));

        const service = yield* provide(syncService);

        client.network.onEvent = service.stampEvent;

        return { client, scope, provide, service };
    });
    let session = yield* launch;

    const attempt = <A, E>(effect: (service: SyncServiceType) => Effect.Effect<A, E, Db>) =>
        Effect.suspend(() => session.provide(effect(session.service))).pipe(
            Effect.catchCause(cause =>
                Effect.sync(() => {
                    if (!calls.isDead) {
                        failures.push(Cause.pretty(cause));
                    }
                })
            )
        );
    const pause = Effect.forEach(Array.from({ length: YIELDS }), () => Effect.yieldNow, { discard: true });
    const settle = Effect.gen(function* () {
        for (let turn = 0; turn < MAX_TURNS; turn += 1) {
            yield* pause;

            const { events } = session.client;
            const [event] = events;

            if (calls.isDead) {
                return;
            }

            if (isDefined(event)) {
                yield* attempt(service => service.dispatchEvent(event));
                events.shift();
            } else if (!(yield* session.client.sendPending)) {
                return;
            }
        }

        failures.push(`${device.name} never settles`);
    });
    const open = Effect.gen(function* () {
        yield* attempt(service => service.start());
        yield* settle;
    });
    const reopen = Effect.gen(function* () {
        const { isOffline } = session.client.network;

        yield* Scope.close(session.scope, Exit.void);
        calls.isDead = false;
        calls.crashAt = Number.MAX_SAFE_INTEGER;
        session = yield* launch;
        session.client.network.isOffline = isOffline;
        yield* open;
    });

    yield* device.run(`UPDATE settings SET cloud_user_record_name = NULL, lineage_id = NULL, cloud_sync_enabled = 1`);

    return {
        ...device,
        person,
        calls,
        statuses,
        failures,
        store: store.holder,
        open,
        reopen,
        settle,
        loseEvents: (isLost: (event: CloudSyncEventType) => boolean) =>
            Effect.sync(() => {
                const { events } = session.client;

                events.push(...events.splice(0).filter(event => !isLost(event)));
            }),
        goToBackground: Effect.andThen(PubSub.publish(foreground, false), pause),
        automaticFetch: Effect.suspend(() => session.client.fetch),
        answerLateSaves: Effect.andThen(
            Effect.suspend(() => session.client.answerLateSaves),
            settle
        ),
        startFetch: Effect.suspend(() => session.provide(session.service.retry)).pipe(Effect.andThen(pause)),
        act: (effect: Parameters<typeof attempt>[0]) => Effect.andThen(attempt(effect), settle),
        crashAfter: (steps: number) =>
            Effect.sync(() => {
                calls.crashAt = calls.count + steps;
            }),
        ask: <A, E>(effect: (service: SyncServiceType) => Effect.Effect<A, E, Db>) =>
            Effect.suspend(() => session.provide(effect(session.service))),
        sync: Effect.gen(function* () {
            yield* TestClock.adjust(1000);
            yield* attempt(service => service.retry);
            yield* attempt(service => service.discoverHousehold);
            yield* settle;
        }),
        setOffline: (isOffline: boolean) =>
            Effect.sync(() => {
                session.client.network.isOffline = isOffline;
            }),
        setNetwork: (network: Partial<typeof session.client.network>) =>
            Effect.sync(() => {
                Object.assign(session.client.network, network);
            }),
        holdSends: (isSendHeld: boolean) =>
            Effect.sync(() => {
                session.client.network.isSendHeld = isSendHeld;
            }),
        pendingSaves: Effect.sync(() => session.client.listPendingSaves()),
        push: (event: CloudSyncEventType) =>
            Effect.andThen(
                Effect.sync(() => void session.client.events.push(event)),
                settle
            ),
        restoreCopy: Effect.andThen(
            Effect.sync(() => {
                store.holder.state = { ...store.holder.state, ...IMPORTED_CLOUD_SYNC_STATE };
            }),
            reopen
        ),
        restoreBackup: Effect.gen(function* () {
            for (const statement of PORTABLE_COPY_STATEMENTS.filter(each => each.startsWith('DELETE') || each.startsWith('UPDATE'))) {
                yield* device.run(statement.replaceAll('migrated.', ''));
            }

            yield* device.run(`UPDATE settings SET cloud_sync_enabled = 1`);
            store.holder.state = {
                ...store.holder.state,
                ...IMPORTED_CLOUD_SYNC_STATE
            };
            yield* reopen;
        }),
        zoneLabel: Effect.map(
            device.column<string>(`SELECT zone_name AS value FROM sync_zone_registry WHERE zone_label = 'personal'`),
            ([name]) => name
        )
    };
});

export const openCloudPhones = Effect.fnUntraced(function* (names: readonly string[]) {
    const cloud = new FakeICloud();
    const devices = yield* openOwnDevices(names);

    return { cloud, phones: yield* Effect.forEach(devices, device => openCloudPhone(cloud, device)) };
});

export const seedPhone = Effect.fnUntraced(function* (phone: CloudPhone) {
    yield* phone.seed.accountPair(null);
    yield* phone.bank(`${phone.name}-expense`);
    yield* phone.bank(`${phone.name}-income`, { seconds: 5 });
    yield* phone.bank(`${phone.name}-extra`, { seconds: 90 });
    yield* phone.run(`UPDATE accounts SET title = '${phone.name}-' || external_id, title_search = '${phone.name}-' || external_id`);
    yield* phone.refreshBalances;
});

export const openOldPhones = Effect.fnUntraced(function* (names: readonly string[]) {
    const { cloud, phones } = yield* openCloudPhones(names);

    cloud.isSwitchHeld = true;

    yield* Effect.forEach(
        phones.filter(({ name }) => name.endsWith('1')),
        seedPhone
    );
    yield* Effect.forEach(phones, ({ open }) => open);
    yield* settlePhones(cloud, phones);
    cloud.isSwitchHeld = false;

    return { cloud, phones };
});

export const openWithOfflineTablet = Effect.gen(function* () {
    const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
    const [phone, tablet] = phones;

    yield* tablet.setOffline(true);

    return { cloud, phones, phone, tablet };
});

export const loseOwnZones = Effect.fnUntraced(function* (cloud: FakeICloud, phones: readonly CloudPhone[], zoneName: string) {
    for (const lost of [zoneName, 'switch-v3', 'Personal']) {
        cloud.purge('_a', lost);
    }

    for (const phone of phones) {
        yield* phone.push({
            kind: CloudSyncEventKindEnum.ZONE_CHANGE,
            event: {
                scope: ICloudSyncScope.PRIVATE,
                modified: [],
                deleted: [{ zoneName, ownerName: '__defaultOwner__', reason: ICloudZoneChangeReason.ENCRYPTED_DATA_RESET }]
            }
        });
    }
});

export const settlePhones = Effect.fnUntraced(function* (cloud: FakeICloud, phones: readonly CloudPhone[]) {
    for (let round = 1; round <= 10; round += 1) {
        const { version } = cloud;

        for (const phone of phones) {
            yield* phone.sync;
        }

        if (cloud.version === version) {
            return round;
        }
    }

    return 11;
});

const listFailures = (phones: readonly CloudPhone[]) =>
    phones.flatMap(({ name, failures }) => (isNotEmptyArray(failures) ? failures.map(failure => `${name}: ${failure}`) : []));

export const expectSwitched = Effect.fnUntraced(function* (cloud: FakeICloud, phones: readonly CloudPhone[]) {
    const [first, ...others] = phones;
    const zoneName = yield* first.zoneLabel;

    expect(zoneName).toMatch(/^personal-v3-(?!lost)/u);
    expect(cloud.find(first.person, zoneName)).toBeDefined();

    for (const phone of others) {
        expect(yield* phone.zoneLabel).toBe(zoneName);
        expect(yield* phone.column(LIVE)).toEqual(yield* first.column(LIVE));
        expect(yield* phone.column(BALANCES)).toEqual(yield* first.column(BALANCES));
    }

    yield* Effect.forEach(phones, phone => phone.matchesLedger);
    yield* Effect.forEach(phones, phone => phone.expectCount(`sync_zone_registry WHERE zone_label = 'switch'`, 0));
    expect(listFailures(phones)).toEqual([]);
    expect(cloud.wrongNames).toEqual([]);
});

export const docZones = (cloud: FakeICloud) =>
    [...cloud.zones.values()].filter(({ zoneName, records }) => zoneName.startsWith('personal-v3-') && records.size > 0);
