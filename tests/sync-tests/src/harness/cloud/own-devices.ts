import { assertStoredBalancesMatchLedger, buildTestDb, resetTestDb } from '@budgie-at/test-kit';
import {
    CloudSyncInstallId,
    SyncFamilyCopyService,
    SyncOwnRecordService,
    SyncSwitchService,
    syncAccountBalanceRefresherLayer
} from '@budgie/cloud-sync';
import { Db } from '@budgie/contracts';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined, isEmptyArray, isNotEmptyArray, isString } from '@rnw-community/shared';

import { testDb } from '../scenario/test-db';

import { readOutboxRows, refreshAllBalances } from './apply-harness';
import { reapplyAutomation } from './automation-harness';
import { editsOf, readsOf } from './merge-edits';
import { OwnCloudZone } from './own-cloud-zone';
import { queryRows } from './share-harness';

import type { SyncStoredCopyInterface, SyncStoredDocInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

export type OwnDevice = Effect.Success<ReturnType<typeof openOwnDevice>>;
export type FamilyZone = OwnCloudZone<SyncStoredCopyInterface>;

const databases = [testDb, await buildTestDb(null), await buildTestDb(null), await buildTestDb(null), await buildTestDb(null)];

const makeOwnZone = (person: string) => new OwnCloudZone<SyncStoredDocInterface>(person, ({ syncId }) => syncId);
export const makeFamilyZone = (host: string): FamilyZone => new OwnCloudZone<SyncStoredCopyInterface>(host, ({ name }) => name);

const openOwnDevice = Effect.fnUntraced(function* (database: DB, name: string, zone: OwnCloudZone<SyncStoredDocInterface>) {
    const person = zone.host;
    const services = yield* Layer.build(
        Layer.mergeAll(SyncOwnRecordService.layer, SyncFamilyCopyService.layer, SyncSwitchService.layer).pipe(
            Layer.provide([syncAccountBalanceRefresherLayer, Layer.succeed(CloudSyncInstallId, Effect.succeed(name))])
        )
    );
    const provide = <A, E>(effect: Effect.Effect<A, E, Db | SyncOwnRecordService | SyncFamilyCopyService | SyncSwitchService>) =>
        effect.pipe(Effect.provideContext(services), Effect.provideService(Db, database));
    const own = yield* provide(SyncOwnRecordService);
    const copies = yield* provide(SyncFamilyCopyService);
    const switching = yield* provide(SyncSwitchService);
    const seen = { own: 0, family: 0 };
    const sent = { own: new Set<string>(), family: new Set<string>() };
    let family: FamilyZone | null = null;

    yield* resetTestDb(database);
    yield* database.$client.unsafe('UPDATE settings SET cloud_user_record_name = ?', [person]);

    const setFamily = Effect.fnUntraced(function* (next: FamilyZone | null) {
        if (next !== family) {
            yield* provide(copies.forget());
            seen.family = 0;
            sent.family.clear();
        }

        family = next;
    });
    const fetchFamily = Effect.gen(function* () {
        if (isDefined(family) && !family.people.has(person)) {
            yield* setFamily(null);
        }

        if (isDefined(family)) {
            const { records: changed, deletedNames } = family.changesSince(seen.family);
            const records = changed.filter(({ tag }) => !sent.family.has(tag));

            seen.family = family.version;

            if (isNotEmptyArray(records) || isNotEmptyArray(deletedNames)) {
                yield* provide(copies.receive(records, deletedNames));
            }
        }
    });
    const joinOnce = Effect.gen(function* () {
        const membership = `${person}/member`;

        if (isDefined(family) && family.people.has(person) && !family.records.has(membership)) {
            family.save(
                { name: membership, recordType: 'Member', copy: { value: null, member: `${name}@${family.version}` }, tag: null },
                null
            );
        }

        yield* fetchFamily;
    });
    const fetchOwn = (limit = Number.MAX_SAFE_INTEGER) =>
        Effect.gen(function* () {
            const changed = zone.changesSince(seen.own).records.slice(0, limit);
            const records = changed.filter(({ tag }) => !sent.own.has(tag));
            const last = changed.at(-1);

            seen.own = isDefined(last) ? (zone.records.get(last.syncId)?.version ?? 0) : seen.own;
            yield* isEmptyArray(records) ? Effect.void : provide(own.receive(records));
        });
    const fetch = Effect.andThen(joinOnce, fetchOwn());

    const uploadAll = Effect.fnUntraced(function* <T>(
        target: OwnCloudZone<T>,
        findUploads: Effect.Effect<readonly (T & { readonly tag: string | null })[], unknown, Db>,
        acknowledge: (records: readonly (T & { readonly tag: string })[]) => Effect.Effect<unknown, unknown, Db>,
        receive: (records: readonly (T & { readonly tag: string })[]) => Effect.Effect<unknown, unknown, Db>,
        limit: number,
        tags: Set<string>
    ) {
        let total = 0;

        while (total < limit) {
            const uploads = (yield* provide(findUploads)).slice(0, limit - total);
            const answers = uploads.map(upload => ({ upload, stored: target.save(upload, upload.tag) }));
            const saved = answers.flatMap(({ stored }) => (isString(stored) ? [] : [{ ...stored.record, tag: stored.tag }]));
            const newer = answers.flatMap(({ upload, stored }) => {
                const server = stored === 'conflict' ? target.records.get(target.nameOf(upload)) : null;

                return isDefined(server) ? [{ ...server.record, tag: server.tag }] : [];
            });

            saved.forEach(({ tag }) => tags.add(tag));
            yield* provide(acknowledge(saved));
            yield* isNotEmptyArray(newer) ? provide(receive(newer)) : Effect.void;
            total += saved.length;

            if (isEmptyArray(uploads) || saved.length + newer.length < uploads.length) {
                break;
            }
        }

        return total;
    });

    const publish = (limit = Number.MAX_SAFE_INTEGER, isLate = false) =>
        Effect.gen(function* () {
            yield* isLate ? Effect.void : fetch;
            expect(yield* provide(own.absorb())).toEqual([]);

            const uploaded = yield* uploadAll(zone, own.findUploads(100), own.acknowledge, own.receive, limit, sent.own);
            const shared = family;

            if (!isDefined(shared) || !shared.people.has(person)) {
                return uploaded;
            }

            const published = yield* uploadAll(
                shared,
                copies.findUploads(100, () => true),
                copies.acknowledge,
                records => copies.receive(records, []),
                limit - uploaded,
                sent.family
            );

            if (shared.host === person) {
                for (const copyName of [...shared.records.keys()].filter(each => !shared.people.has(each.split('/')[0]))) {
                    shared.remove(copyName);
                }
            }

            return uploaded + published;
        });

    const allSyncIds = Effect.map(
        queryRows<{ readonly syncId: string }>(
            database,
            `SELECT sync_id AS syncId FROM transactions WHERE sync_zone = 'personal' ORDER BY id`
        ),
        rows => rows.map(({ syncId }) => syncId)
    );

    return {
        name,
        person,
        database,
        zone,
        ...readsOf(database),
        ...editsOf(database),
        provide,
        own,
        copies,
        switching,
        seen,
        fetch,
        fetchFamily,
        fetchOwn,
        publish,
        sync: Effect.andThen(fetch, publish()),
        match: Effect.flatMap(allSyncIds, syncIds => reapplyAutomation(database, syncIds)),
        matchesLedger: assertStoredBalancesMatchLedger(database),
        outbox: readOutboxRows(database),
        refreshBalances: refreshAllBalances(database),
        getFamily: () => family,
        setFamily,
        share: (accountSyncId: string, isShared = true) => provide(copies.share(accountSyncId, isShared)),
        join: (next: FamilyZone) =>
            Effect.gen(function* () {
                yield* setFamily(next);
                next.people.add(person);

                yield* joinOnce;
            }),
        leave: Effect.gen(function* () {
            for (const copyName of [...(family?.records.keys() ?? [])].filter(each => each.startsWith(`${person}/`))) {
                family?.remove(copyName);
            }

            family?.people.delete(person);
            yield* setFamily(null);
        })
    };
});

export const openOwnDevices = (names: readonly string[]) =>
    Effect.gen(function* () {
        const zones = new Map([...new Set(names.map(name => name[0]))].map(person => [person, makeOwnZone(person)]));

        return yield* Effect.forEach(names, (name, index) =>
            openOwnDevice(databases[index], name, zones.get(name[0]) ?? makeOwnZone(name[0]))
        );
    });

export const settleOwnDevices = (devices: readonly OwnDevice[], isMatching = false) =>
    Effect.gen(function* () {
        for (let round = 1; round <= 10; round += 1) {
            let sent = 0;

            for (const device of devices) {
                yield* TestClock.adjust(1000);
                yield* device.fetch;
                yield* isMatching ? device.match : Effect.void;
                sent += yield* device.publish();
            }

            if (sent === 0) {
                return round;
            }
        }

        return 11;
    });

export const openOwnFamily = Effect.gen(function* () {
    const devices = yield* openOwnDevices(['a1', 'a2', 'b1']);
    const [phone, tablet, partner] = devices;
    const family = makeFamilyZone('a');

    yield* phone.seed.accountPair();
    yield* phone.bank('tx-expense');
    yield* phone.bank('tx-income', { seconds: 5 });
    yield* Effect.forEach(devices, device => device.setFamily(family));
    yield* phone.join(family);
    yield* partner.join(family);

    const settle = settleOwnDevices(devices);
    const [shared, hidden] = yield* phone.column<string>('SELECT sync_id AS value FROM accounts ORDER BY id');

    expect(yield* settle).toBeLessThan(4);

    return {
        phone,
        tablet,
        partner,
        family,
        shared,
        hidden,
        settle,
        everything: () => JSON.stringify([...family.records.values()]),
        published: () => JSON.stringify(family.history)
    };
});
