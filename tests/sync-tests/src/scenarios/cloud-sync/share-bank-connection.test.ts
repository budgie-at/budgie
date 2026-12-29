import { makeTestDbLayer } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncApplyService } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, Db, ExternalSourceEnum, PERSONAL_SYNC_ZONE, RuleActionTypeEnum, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import {
    expectLedgers,
    onShareDevice,
    pullHousehold,
    shareAndUpload,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { drainOutbox, onDevice } from '../../harness/cloud/apply-harness';
import { AMOUNT, editsOf, readsOf } from '../../harness/cloud/merge-edits';
import { openRecord } from '../../harness/cloud/merge-records';
import { prepareDevice, pullAll, pullZones, queryRows, syncBoth } from '../../harness/cloud/share-harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB } from '@budgie/contracts';

const TOKEN = '{"sessionId":"private-session","applicationId":"private-application"}';
const HISTORY = 'private-history';
const CONNECTED = `SELECT a.external_id || ' ' || i.label AS value FROM accounts a INNER JOIN bank_integrations i ON i.id = a.integration_id ORDER BY 1`;
const LINK = `UPDATE accounts SET integration_id = (SELECT id FROM bank_integrations WHERE label = 'Bank') WHERE external_id = 'mono-from'`;
const RENAME = `UPDATE bank_integrations SET label = 'Renamed' WHERE label = 'Bank'`;
const ZONES = [
    [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE],
    [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
] as const;
const CONNECTION = 'SELECT sync_zone AS value FROM bank_integrations';
const LINKED = 'SELECT external_id AS value FROM accounts WHERE integration_id IS NOT NULL ORDER BY 1';
const PLACES = `SELECT sync_zone || ' ' || label AS value FROM bank_integrations ORDER BY 1`;
const TITLES = `SELECT title AS value FROM accounts WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' ORDER BY external_id`;

const toJson = Schema.encodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

const start = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
    const memberDb = Context.get(yield* Layer.build(makeTestDbLayer(null)), Db);
    const [phone, tablet, member] = [testDb, deviceB, memberDb].map(database => ({ ...editsOf(database), ...readsOf(database) }));

    yield* prepareDevice(memberDb, SyncZoneRoleEnum.PARTICIPANT);
    clouds.personal.isStrict = true;
    clouds.household.isStrict = true;
    yield* phone.seed.accountPair();
    yield* phone.topUp;
    yield* seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId: yield* phone.accountId() });
    yield* uploadDevice(testDb, clouds);
    yield* pullAll(deviceB, clouds, 'tablet');

    const share = (database: DB) =>
        Effect.forEach(['mono-from', 'mono-to'], externalId =>
            Effect.flatMap(editsOf(database).accountId(externalId), id => shareAndUpload(database, clouds, id))
        );
    const connect = (...externalIds: readonly string[]) =>
        Effect.gen(function* () {
            const { id } = yield* phone.seed.bankIntegration({
                provider: ExternalSourceEnum.ENABLE_BANKING,
                token: TOKEN,
                label: 'Bank'
            });

            yield* phone.run(
                `UPDATE bank_integrations SET history_progress = ?, owner_install_id = 'phone', external_client_id = '42'`,
                HISTORY
            );
            yield* Effect.forEach(externalIds, externalId =>
                phone.run(`UPDATE accounts SET integration_id = ${id} WHERE external_id = ?`, externalId)
            );
        });
    const pullMember = pullHousehold(memberDb, clouds, 'member');
    const settle = Effect.gen(function* () {
        yield* syncBoth(deviceB, clouds);
        yield* pullMember;
        yield* uploadDevice(memberDb, clouds);
        yield* syncBoth(deviceB, clouds);
        yield* syncBoth(deviceB, clouds);
        yield* pullMember;

        for (const device of [phone, tablet, member]) {
            yield* device.expectCount('sync_pending', 0);
            yield* device.expectCount('sync_outbox', 0);
        }
        yield* expectLedgers(testDb, deviceB, memberDb);
    });
    const unshare = (database: DB) =>
        Effect.flatMap(editsOf(database).accountId(), id =>
            onShareDevice(
                database,
                Effect.flatMap(HouseholdShareService, service => service.unshareAccount(id))
            )
        );
    const linkKnownConnection = Effect.gen(function* () {
        yield* phone.openAccount('mono-new');
        yield* share(testDb);
        yield* connect('mono-new');
        yield* syncBoth(deviceB, clouds);
        yield* pullMember;
        yield* phone.run(LINK);
    });
    const sentConnections = Effect.sync(() =>
        clouds.household
            .pull('reader')
            .flatMap(({ records }) => records.map(openRecord))
            .filter(({ recordType }) => recordType === 'BankIntegration')
    );

    return {
        deviceB,
        memberDb,
        clouds,
        phone,
        tablet,
        member,
        share,
        unshare,
        connect,
        linkKnownConnection,
        pullMember,
        settle,
        sentConnections
    };
});

type Devices = Effect.Success<typeof start>;

const orders: Readonly<Record<string, (devices: Devices) => Effect.Effect<unknown, unknown, Db>>> = {
    'before the account is shared': ({ connect, clouds, share }) =>
        connect('mono-from').pipe(Effect.andThen(uploadDevice(testDb, clouds)), Effect.andThen(share(testDb))),
    'after the member downloaded the account': ({ connect, share, pullMember }) =>
        share(testDb).pipe(Effect.andThen(pullMember), Effect.andThen(connect('mono-from'))),
    'before the member downloads the shared account': ({ connect, share }) => Effect.andThen(share(testDb), connect('mono-from')),
    ...Object.fromEntries(
        ZONES.map(zones => [
            `offline while the tablet shares, downloading ${zones[0]} first`,
            ({ connect, share, deviceB, clouds }: Devices) =>
                connect('mono-from').pipe(
                    Effect.andThen(share(deviceB)),
                    Effect.andThen(Effect.forEach(zones, zone => pullZones(testDb, clouds[zone], 'phone', [zone])))
                )
        ])
    ),
    'on an older version that left the member waiting': ({ connect, clouds, share, pullMember, member }) =>
        Effect.gen(function* () {
            yield* share(testDb);
            yield* connect('mono-from');
            yield* drainOutbox(testDb, clouds);
            yield* pullMember;
            expect(yield* member.column(`SELECT record_type AS value FROM sync_pending ORDER BY 1`)).toContain('Account');
        })
};

describe('cloud-sync/connecting a bank to a shared account', () => {
    shareDevices('three devices', it => {
        it.effect.each(Object.keys(orders))('gives the member the account when the bank is connected %s', order =>
            Effect.gen(function* () {
                const devices = yield* start;
                const { phone, tablet, member, memberDb, clouds, settle, sentConnections } = devices;

                yield* orders[order](devices);
                yield* settle;

                for (const device of [phone, tablet, member]) {
                    expect(yield* device.column(CONNECTED)).toEqual(['mono-from Bank']);
                    yield* device.expectBalances([-AMOUNT, AMOUNT]);
                    yield* device.expectCount('transactions', 1);
                    yield* device.expectCount('rules', 1);
                }

                const [connection, ...others] = yield* sentConnections;
                const { createdAt, updatedAt, movedFrom, ...sent } = Object.fromEntries(
                    Object.entries(connection.encryptedFields).filter(([, value]) => value !== null)
                );

                expect(others).toEqual([]);
                expect([createdAt, updatedAt, movedFrom]).toEqual([expect.any(Number), expect.any(Number), PERSONAL_SYNC_ZONE]);
                expect(sent).toEqual({ provider: 'ENABLE_BANKING', label: 'Bank', externalClientId: '42', ownerInstallId: 'phone' });
                expect(
                    yield* queryRows(memberDb, 'SELECT provider, label, token, history_progress, owner_install_id FROM bank_integrations')
                ).toEqual([
                    {
                        provider: 'ENABLE_BANKING',
                        label: 'Bank',
                        token: `synced-device-placeholder:${connection.recordName}`,
                        history_progress: null,
                        owner_install_id: 'phone'
                    }
                ]);
                yield* member.expectCount('bank_syncs', 0);

                yield* member.run(`UPDATE accounts SET title = 'Joint' WHERE external_id = 'mono-from'`);
                expect((yield* uploadDevice(memberDb, clouds)).saves).toHaveLength(1);
                yield* settle;
                expect((yield* phone.column<string>(TITLES))[0]).toBe('Joint');
            })
        );

        it.effect.each([true, false])(
            'takes the connection back when the tablet un-shares the account meanwhile, bank also used by a private account: %s',
            isShared =>
                Effect.gen(function* () {
                    const { phone, member, deviceB, clouds, share, unshare, connect, pullMember, settle, sentConnections } = yield* start;

                    yield* phone.openAccount('mono-new');
                    yield* share(testDb);
                    yield* pullAll(deviceB, clouds, 'tablet');
                    yield* connect('mono-from', ...(isShared ? ['mono-new'] : []));
                    yield* uploadDevice(testDb, clouds);
                    yield* pullMember;
                    yield* unshare(deviceB);
                    yield* settle;
                    expect(yield* sentConnections).toEqual([]);
                    yield* member.expectCount('bank_integrations', 0);
                    expect(yield* phone.column('SELECT token AS value FROM bank_integrations')).toEqual([TOKEN]);
                    yield* phone.expectCount(`bank_integrations WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`, 1);
                })
        );

        it.effect.each(ZONES.map(zones => ({ zones })))(
            'keeps one connection when it is renamed again before the tablet downloads, $zones first',
            ({ zones }) =>
                Effect.gen(function* () {
                    const { phone, tablet, member, deviceB, clouds, linkKnownConnection, settle } = yield* start;

                    yield* phone.seed.bankIntegration({ provider: ExternalSourceEnum.ENABLE_BANKING, token: 'other', label: 'Same bank' });
                    yield* linkKnownConnection;
                    yield* uploadDevice(testDb, clouds);
                    yield* phone.run(RENAME);
                    yield* uploadDevice(testDb, clouds);
                    yield* Effect.forEach(zones, zone => pullZones(deviceB, clouds[zone], 'tablet', [zone]));
                    yield* settle;

                    for (const device of [phone, tablet]) {
                        expect(yield* device.column(CONNECTED)).toEqual(['mono-from Renamed', 'mono-new Renamed']);
                        expect(yield* device.column(PLACES)).toEqual(['household Renamed', 'personal Same bank']);
                    }
                    expect(yield* member.column(PLACES)).toEqual(['household Renamed']);
                })
        );

        it.effect('moves the new connection when the same bank was disconnected and connected again', () =>
            Effect.gen(function* () {
                const { phone, tablet, member, deviceB, clouds, linkKnownConnection, connect, settle } = yield* start;

                yield* linkKnownConnection;
                yield* syncBoth(deviceB, clouds);
                yield* phone.run('DELETE FROM bank_integrations');
                yield* connect('mono-new');
                yield* uploadDevice(testDb, clouds);
                yield* phone.run(LINK);
                yield* settle;

                for (const device of [phone, tablet]) {
                    expect(yield* device.column(CONNECTED)).toEqual(['mono-from Bank', 'mono-new Bank']);
                    expect(yield* device.column(PLACES)).toEqual(['household Bank']);
                }
                expect(yield* member.column(PLACES)).toEqual(['household Bank']);
            })
        );

        it.effect.each([
            { holder: 'private', zones: [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], onCopy: 'mono-to', left: 1 },
            { holder: 'private', zones: [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], onCopy: 'mono-from', left: 1 },
            { holder: 'shared', zones: [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE], onCopy: 'mono-from', left: 2 },
            { holder: 'shared', zones: [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE], onCopy: 'mono-new', left: 2 }
        ])(
            'keeps the token and every link when an older version left a second copy, token on the $holder one, $onCopy on the other',
            ({ zones: [tokenZone, copyZone], onCopy, left }) =>
                Effect.gen(function* () {
                    const { phone, tablet, member, clouds, linkKnownConnection, settle } = yield* start;

                    yield* linkKnownConnection;
                    yield* phone.run('UPDATE bank_integrations SET sync_zone = ?', tokenZone);
                    yield* phone.run(
                        `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT 'BankIntegration', sync_zone, sync_id FROM bank_integrations
                            WHERE true ON CONFLICT DO NOTHING`
                    );
                    yield* phone.run(
                        `INSERT INTO bank_integrations (provider, token, label, sync_id, sync_zone, created_at, updated_at)
                            SELECT provider, 'synced-device-placeholder:' || sync_id, 'Copy', sync_id, ?, created_at, updated_at FROM bank_integrations`,
                        copyZone
                    );
                    yield* phone.run(
                        `UPDATE accounts SET integration_id = (SELECT id FROM bank_integrations WHERE label = 'Copy') WHERE external_id = ?`,
                        onCopy
                    );
                    yield* phone.run(`UPDATE transactions SET title = 'Edited'`);
                    yield* uploadDevice(testDb, clouds);
                    expect(yield* phone.column(`${CONNECTION} WHERE token = '${TOKEN}'`)).toEqual([HOUSEHOLD_SYNC_ZONE]);
                    yield* phone.expectCount('bank_integrations', left);
                    yield* settle;

                    const linked = ['mono-from', 'mono-new', ...(onCopy === 'mono-to' ? ['mono-to'] : [])];

                    for (const device of [phone, tablet]) {
                        expect(yield* device.column(LINKED)).toEqual(linked);
                    }
                    expect(yield* member.column(LINKED)).toEqual(linked.filter(externalId => externalId !== 'mono-new'));
                    expect(yield* phone.column(`${CONNECTION} WHERE token = '${TOKEN}'`)).toEqual([HOUSEHOLD_SYNC_ZONE]);
                    for (const device of [tablet, member]) {
                        expect(yield* device.column(CONNECTION)).toEqual([HOUSEHOLD_SYNC_ZONE]);
                        expect(yield* device.column('SELECT title AS value FROM transactions')).toEqual(['Edited']);
                    }
                })
        );

        it.effect('leaves the connection private on a tablet that has not downloaded the un-shared account yet', () =>
            Effect.gen(function* () {
                const { tablet, deviceB, clouds, share, connect } = yield* start;

                yield* connect('mono-from');
                yield* share(testDb);
                yield* pullAll(deviceB, clouds, 'tablet');
                yield* tablet.run('UPDATE bank_integrations SET sync_zone = ?', PERSONAL_SYNC_ZONE);
                yield* tablet.run(`UPDATE transactions SET title = 'Edited'`);
                yield* uploadDevice(deviceB, clouds);
                expect(yield* tablet.column(CONNECTION)).toEqual([PERSONAL_SYNC_ZONE]);
            })
        );

        it.effect('repairs a tablet on which an older version held the moved connection back', () =>
            Effect.gen(function* () {
                const { phone, tablet, deviceB, clouds, linkKnownConnection, settle } = yield* start;

                yield* linkKnownConnection;
                yield* uploadDevice(testDb, clouds);
                yield* phone.run(RENAME);
                yield* uploadDevice(testDb, clouds);

                const records = [...clouds.personal.pull('tablet'), ...clouds.household.pull('tablet')].flatMap(batch => batch.records);

                for (const incoming of records) {
                    const { recordType, recordName, zone } = openRecord(incoming);

                    yield* tablet.run(
                        `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                            VALUES (?, ?, ?, 'SchemaVersion', ?, ?, ?)`,
                        zone,
                        recordName,
                        recordType,
                        zone,
                        String(incoming.systemFields),
                        toJson(incoming.record)
                    );
                }
                yield* onDevice(
                    deviceB,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );
                yield* settle;
                expect(yield* tablet.column(PLACES)).toEqual(['household Renamed']);
                expect(yield* tablet.column(CONNECTED)).toEqual(['mono-from Renamed', 'mono-new Renamed']);
            })
        );

        it.effect.each(
            ['phone', 'tablet'].flatMap(device => ZONES.flatMap(zones => ['SELECT 1', RENAME].map(edit => ({ device, zones, edit }))))
        )(
            'loses no transaction when the $device un-shares while the other device is behind, $zones first, $edit',
            ({ device, zones, edit }) =>
                Effect.gen(function* () {
                    const { phone, tablet, member, deviceB, clouds, unshare, linkKnownConnection, pullMember } = yield* start;
                    const [source, behind, reader] =
                        device === 'phone' ? ([testDb, deviceB, 'tablet'] as const) : ([deviceB, testDb, 'phone'] as const);

                    yield* linkKnownConnection;
                    yield* syncBoth(deviceB, clouds);
                    yield* pullMember;
                    yield* unshare(source);
                    yield* uploadDevice(source, clouds);
                    yield* editsOf(behind).run(edit);
                    yield* uploadDevice(behind, clouds);
                    yield* Effect.forEach(zones, zone => pullZones(behind, clouds[zone], reader, [zone]));
                    yield* syncBoth(deviceB, clouds);
                    yield* syncBoth(deviceB, clouds);
                    yield* pullMember;

                    for (const { expectBalances, expectCount } of [phone, tablet]) {
                        yield* expectBalances([-AMOUNT, AMOUNT]);
                        yield* expectCount('transactions WHERE deleted_at IS NULL', 1);
                        yield* expectCount('sync_outbox', 0);
                    }
                    yield* member.expectCount(`accounts WHERE external_id = 'mono-from'`, 0);
                    yield* expectLedgers(testDb, deviceB);
                })
        );
    });
});
