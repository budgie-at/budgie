import {
    CloudSyncErrorReasonEnum,
    CloudSyncEventKindEnum,
    CloudSyncStatusEnum,
    ICloudErrorCode,
    ICloudSyncScope
} from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, MOVED_ENTRIES_SYNC_ZONE } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { BALANCES, docZones, expectSwitched, openOldPhones, openWithOfflineTablet, settlePhones } from '../../harness/cloud/cloud-phones';
import { LIVE } from '../../harness/cloud/own-program-checks';

import type { CloudPhone } from '../../harness/cloud/cloud-phones';
import type { FakeICloud } from '../../harness/cloud/fake-icloud';

const TOO_LONG = `UPDATE transactions SET comment = hex(zeroblob(475000)) WHERE external_id = 'a1-expense'`;

const HELD_EDITS = `sync_record WHERE sync_zone = '${MOVED_ENTRIES_SYNC_ZONE}'`;
const HOLD_EDIT = `INSERT INTO sync_record (sync_zone, sync_id, record_type, payload)
    VALUES ('${MOVED_ENTRIES_SYNC_ZONE}', 'held', '${MOVED_ENTRIES_SYNC_ZONE}', '{"destination":"${HOUSEHOLD_SYNC_ZONE}","awaited":1}')`;

const readSwitchRecord = (cloud: FakeICloud) => `${cloud.find('_a', 'switch-v3')?.records.get('switch')?.fields['doc']}`;

const reopenSwitch = Effect.fnUntraced(function* (cloud: FakeICloud, phone: CloudPhone) {
    const records = cloud.find('_a', 'switch-v3')?.records;
    const record = records?.get('switch');

    if (record !== undefined) {
        const content = `${record.fields['doc']}`.replace('"isDone":true', '"isDone":false');

        records?.set('switch', { ...record, fields: { doc: content } });
    }

    yield* phone.run(
        `INSERT INTO sync_zone_registry (zone_label, zone_name, owner_name, database_scope, role)
        SELECT 'switch', zone_name, owner_name, database_scope, role FROM sync_zone_registry WHERE zone_label = 'personal'`
    );
});

const openWithExtraPayment = Effect.gen(function* () {
    const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
    const [phone, tablet] = phones;
    const before = yield* tablet.column(LIVE);
    const [syncId] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'a1-extra'`);

    return { cloud, phones, phone, tablet, before, syncId };
});

const openFirstSwitched = Effect.gen(function* () {
    const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
    const [phone, tablet] = phones;

    yield* settlePhones(cloud, [phone]);

    return { cloud, phones, phone, tablet };
});

const expectUntouched = Effect.fnUntraced(function* (phone: CloudPhone, before: readonly unknown[]) {
    expect(yield* phone.zoneLabel).toBe('Personal');
    expect(yield* phone.column(LIVE)).toEqual(before);
});

const shortenRefusedChange = Effect.fnUntraced(function* (cloud: FakeICloud, phones: readonly CloudPhone[]) {
    const [phone] = phones;

    expect(phone.statuses.at(-1)).toMatchObject({
        status: CloudSyncStatusEnum.ERROR,
        errorReason: CloudSyncErrorReasonEnum.CHANGES_REJECTED
    });
    yield* phone.edit(`UPDATE transactions SET comment = 'Short' WHERE external_id = 'a1-expense'`);
    yield* settlePhones(cloud, phones);
    yield* expectSwitched(cloud, phones);
});

const switchWithChangedRecord = Effect.fnUntraced(function* (
    cloud: FakeICloud,
    phone: CloudPhone,
    syncId: string,
    change: (doc: string) => { readonly schemaVersion?: number; readonly fields?: { readonly doc: string } }
) {
    yield* settlePhones(cloud, [phone]);

    const records = cloud.find('_a', yield* phone.zoneLabel)?.records;
    const record = records?.get(syncId);

    expect(record).toBeDefined();

    if (record !== undefined) {
        records?.set(syncId, { ...record, ...change(`${record.fields['doc']}`) });
    }

    return () => {
        if (record !== undefined) {
            records?.set(syncId, record);
        }
    };
});

it.effect('one phone moves its data and the other takes the new zone', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;
        const before = yield* phone.column(BALANCES);

        expect(yield* phone.zoneLabel).toBe('Personal');
        expect(yield* tablet.column(BALANCES)).toEqual(before);
        expect(yield* settlePhones(cloud, phones)).toBeLessThan(6);
        yield* expectSwitched(cloud, phones);
        expect(yield* tablet.column(BALANCES)).toEqual(before);
        expect([phone.calls.safetyCopies, tablet.calls.safetyCopies]).toEqual([1, 1]);

        yield* tablet.edit(`UPDATE transactions SET comment = 'From the tablet' WHERE external_id = 'a1-expense'`);
        expect(yield* settlePhones(cloud, phones)).toBeLessThan(4);
        yield* phone.expectCount(`transactions WHERE comment = 'From the tablet'`, 1);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a phone that lost the claim changes nothing and takes the zone of the winner', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;
        const before = yield* tablet.column(LIVE);

        yield* tablet.holdSends(true);
        yield* tablet.sync;
        yield* tablet.expectCount(`sync_zone_registry WHERE zone_label = 'switch'`, 1);
        yield* phone.sync;

        const winner = yield* phone.zoneLabel;

        yield* tablet.holdSends(false);
        yield* tablet.settle;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(yield* tablet.column(LIVE)).toEqual(before);
        expect(docZones(cloud).map(({ zoneName }) => zoneName)).toEqual([winner]);
    })
);

it.effect('a zone that did not arrive completely never replaces the data', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, before, syncId } = yield* openWithExtraPayment;

        yield* phone.sync;
        yield* phone.sync;
        cloud.hiddenNames.add(syncId);

        for (let round = 0; round < 3; round += 1) {
            yield* tablet.sync;
            yield* expectUntouched(tablet, before);
        }

        yield* tablet.reopen;
        expect(tablet.calls.safetyCopies).toBe(0);
        cloud.reveal();
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(yield* tablet.column(LIVE)).toEqual(before);
    })
);

it.effect.each([{ isMoved: false }, { isMoved: true }])(
    'another phone takes over after 7 days, and the first one joins it with its own payments: moved $isMoved',
    ({ isMoved }) =>
        Effect.gen(function* () {
            const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
            const [phone, tablet] = phones;

            yield* isMoved ? phone.sync.pipe(Effect.andThen(phone.setOffline(true))) : phone.holdSends(true);

            if (!isMoved) {
                yield* phone.sync;
                yield* phone.holdSends(false);
                yield* phone.crashAfter(3);
                yield* phone.settle;
            }

            expect(cloud.names('_a', 'switch-v3')).toEqual(['switch']);

            if (isMoved) {
                yield* reopenSwitch(cloud, phone);
                yield* phone.bank('a1-expense-late', { seconds: 500 });
            }

            yield* TestClock.adjust('6 days');
            yield* tablet.sync;
            expect(yield* tablet.zoneLabel).toBe('Personal');
            yield* TestClock.adjust('2 days');
            yield* tablet.sync;
            yield* tablet.sync;
            expect(yield* tablet.zoneLabel).toMatch(/^personal-v3-/u);

            const zoneName = yield* tablet.zoneLabel;

            yield* phone.setOffline(false);
            yield* phone.reopen;
            yield* settlePhones(cloud, phones);
            yield* expectSwitched(cloud, phones);
            expect(yield* phone.zoneLabel).toBe(zoneName);
            yield* tablet.expectCount(`transactions WHERE external_id = 'a1-expense-late'`, isMoved ? 1 : 0);
        })
);

it.effect('a full iCloud keeps the old sync and the switch goes on once there is space', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone] = phones;

        cloud.fullAccounts.add('_a');
        yield* phone.sync;
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        expect(phone.statuses.at(-1)?.isQuotaExceeded).toBe(true);
        cloud.fullAccounts.clear();
        yield* phone.holdSends(true);
        yield* phone.sync;
        yield* phone.holdSends(false);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(phone.statuses.at(-1)).toMatchObject({ isQuotaExceeded: false, status: CloudSyncStatusEnum.IDLE });

        cloud.fullAccounts.add('_a');
        yield* phone.edit(`UPDATE transactions SET comment = 'Waits for space' WHERE external_id = 'a1-expense'`);
        yield* phone.sync;
        expect(phone.statuses.at(-1)?.isQuotaExceeded).toBe(true);
        cloud.fullAccounts.clear();
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        yield* phones[1].expectCount(`transactions WHERE comment = 'Waits for space'`, 1);
    })
);

it.effect('changes made on two phones at the same time meet on both', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;

        yield* settlePhones(cloud, phones);
        yield* phone.edit(`UPDATE transactions SET comment = 'Phone' WHERE external_id = 'a1-expense'`);
        yield* tablet.edit(`UPDATE transactions SET title = 'Tablet' WHERE external_id = 'a1-expense'`);
        yield* tablet.holdSends(true);
        yield* tablet.sync;
        yield* phone.sync;
        yield* tablet.holdSends(false);
        yield* tablet.settle;
        expect(yield* settlePhones(cloud, phones)).toBeLessThan(4);
        yield* expectSwitched(cloud, phones);

        for (const each of phones) {
            yield* each.expectCount(`transactions WHERE comment = 'Phone' AND title = 'Tablet'`, 1);
        }
    })
);

it.effect('a failed safety copy leaves the phone on the old sync and shows it', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;
        const before = yield* phone.column(LIVE);

        phone.calls.isCopyFailing = true;
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        expect(phone.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.ERROR);
        yield* phone.edit(`UPDATE transactions SET comment = 'Old sync' WHERE external_id = 'a1-expense'`);
        yield* phone.sync;
        yield* tablet.sync;
        yield* tablet.expectCount(`transactions WHERE comment = 'Old sync'`, 1);
        yield* phone.edit(`UPDATE transactions SET comment = '' WHERE external_id = 'a1-expense'`);
        expect(yield* phone.column(LIVE)).toEqual(before);
        phone.calls.isCopyFailing = false;
        yield* phone.reopen;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect.each(['a1', 'a2'])(
    'a crash after any step of the switch loses nothing and the next start finishes it: %s',
    name =>
        Effect.gen(function* () {
            const names = name === 'a1' ? ['a1'] : ['a1', 'a2'];
            let steps = 1;

            for (let step = 1; step <= steps; step += 1) {
                const { cloud, phones } = yield* openOldPhones(names);
                const [phone] = phones;
                const crashed = phones[phones.length - 1];
                const before = yield* phone.column(LIVE);

                yield* crashed === phone ? Effect.void : Effect.andThen(phone.sync, phone.sync);
                yield* crashed.crashAfter(step);
                yield* crashed.sync;
                yield* crashed.sync;
                steps = crashed.calls.isDead ? step + 1 : step;
                expect(yield* crashed.column(LIVE)).toEqual(before);
                yield* crashed.reopen;
                yield* settlePhones(cloud, phones);
                yield* expectSwitched(cloud, phones);
                expect(yield* crashed.column(LIVE)).toEqual(before);
                expect(docZones(cloud)).toHaveLength(1);
            }

            expect(steps).toBeGreaterThan(20);
        }),
    120_000
);

it.effect('a phone that takes the zone imports again what only it had imported', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openWithOfflineTablet;

        yield* tablet.bank('a1-expense-late', { seconds: 600 });
        yield* tablet.bank('a1-income-late', { seconds: 700 });
        yield* tablet.run(`INSERT INTO bank_syncs (account_id, provider, mode, setup_balance, forward_sync_from_at, forward_synced_at, backward_sync_from_at)
            SELECT id, 'MONOBANK', IIF(external_id = 'mono-from', 'FORWARD', 'BACKWARD'), 7, IIF(external_id = 'mono-from', NULL, 1890000000), 1890000000, 1
            FROM accounts`);
        yield* settlePhones(cloud, [phone]);
        yield* tablet.setOffline(false);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        yield* tablet.expectCount(`transactions WHERE external_id LIKE '%-late'`, 0);
        expect(
            yield* tablet.column(
                `SELECT json_array(mode, setup_balance, forward_sync_from_at, backward_sync_from_at) AS value FROM bank_syncs ORDER BY mode`
            )
        ).toEqual(['["BACKWARD",7,1890000000,1890000000]', `["FORWARD",null,${OPERATED_AT.getTime() / 1000 + 600},1]`]);
    })
);

it.effect('a phone that takes the zone asks its bank again at once, whatever the pause between two requests is', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openWithOfflineTablet;

        yield* tablet.bank('a1-expense-late', { seconds: 600 });
        yield* tablet.run(`INSERT INTO bank_syncs (account_id, provider, mode, forward_sync_from_at, forward_synced_at)
            SELECT id, IIF(external_id = 'mono-from', 'ENABLE_BANKING', 'INZHUR'), 'FORWARD', 1890000000, 1000 FROM accounts`);
        yield* tablet.run(`UPDATE accounts SET external_source = 'ENABLE_BANKING'`);
        yield* settlePhones(cloud, [phone]);
        yield* tablet.setOffline(false);
        yield* settlePhones(cloud, phones);
        yield* tablet.expectCount(`transactions WHERE external_id LIKE '%-late'`, 0);
        expect(
            yield* tablet.column(`SELECT json_array(provider, forward_sync_from_at, forward_synced_at) AS value FROM bank_syncs ORDER BY 1`)
        ).toEqual([`["ENABLE_BANKING",${OPERATED_AT.getTime() / 1000 + 600},null]`, '["INZHUR",1890000000,1000]']);
    })
);

it.effect('a phone that takes the zone reads the whole Binance history of the key again', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openWithOfflineTablet;

        for (const each of phones) {
            yield* each.run(`INSERT INTO bank_integrations (id, provider, token, history_progress, sync_id)
                VALUES (1, 'BINANCE', 'key', '{}', 'key-1'), (2, 'BINANCE', 'other', '{}', 'key-2')`);
            yield* each.run(`UPDATE accounts SET external_source = 'BINANCE', integration_id = 1`);
        }

        yield* tablet.bank('a1-expense-late', { seconds: 600 });
        yield* tablet.run(`INSERT INTO bank_syncs (account_id, provider, mode, forward_sync_from_at, forward_synced_at, binance_trade_cursor)
            SELECT id, 'BINANCE', 'FORWARD', 1890000000, 1990000000, '{"ADAUSDT":42}' FROM accounts`);
        yield* settlePhones(cloud, [phone]);
        yield* tablet.setOffline(false);
        yield* settlePhones(cloud, phones);
        yield* tablet.expectCount(`transactions WHERE external_id LIKE '%-late'`, 0);
        yield* tablet.expectCount(
            `bank_syncs WHERE binance_trade_cursor IS NULL AND forward_synced_at = ${OPERATED_AT.getTime() / 1000 + 600}`,
            2
        );
        yield* tablet.expectCount('bank_integrations WHERE id = 1 AND history_progress IS NULL', 1);
        yield* tablet.expectCount('bank_integrations WHERE id = 2 AND history_progress IS NOT NULL', 1);
    })
);

it.effect('records of the new sync that an older app kept do not stop the switch', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1']);
        const [phone] = phones;

        yield* phone.run(`INSERT INTO sync_zone_registry (zone_label, zone_name, owner_name, database_scope, role)
            VALUES ('household', 'household-v3', '_b', 'SHARED', 'PARTICIPANT')`);
        yield* phone.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
            VALUES ('SyncDoc', 'household', 'copy/_b/any', 'schemaVersion', '3', '{}')`);
        yield* phone.reopen;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a phone claims nothing while old records wait, and takes a finished zone in spite of them', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;

        for (const each of phones) {
            yield* each.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
                VALUES ('Transaction', 'personal', 'waiting', 'Account', 'unknown', '{}')`);
        }

        yield* settlePhones(cloud, phones);
        expect(cloud.find('_a', 'switch-v3')).toBeUndefined();
        expect(yield* phone.zoneLabel).toBe('Personal');

        yield* phone.run(`DELETE FROM sync_pending`);
        yield* settlePhones(cloud, [phone]);
        expect(readSwitchRecord(cloud)).toContain('"isDone":true');

        cloud.purge('_a', 'Household');
        yield* tablet.run(HOLD_EDIT);
        yield* tablet.sync;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(tablet.calls.safetyCopies).toBe(1);
        yield* tablet.expectCount('sync_pending', 0);
        yield* tablet.expectCount(HELD_EDITS, 0);
    })
);

it.effect('a local switch waits until the phone can check the destination of a held edit', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1']);
        const [phone] = phones;

        cloud.purge('_a', 'Household');
        yield* phone.run(HOLD_EDIT);
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        yield* phone.expectCount(HELD_EDITS, 1);
        expect(cloud.find('_a', 'switch-v3')).toBeUndefined();

        cloud.ensure('_a', 'Household');
        yield* settlePhones(cloud, phones);
        yield* phone.expectCount(HELD_EDITS, 0);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a change that iCloud can never take is shown, and the phone claims nothing', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone] = phones;

        yield* phone.edit(TOO_LONG);
        yield* settlePhones(cloud, [phone]);
        expect(cloud.find('_a', 'switch-v3')).toBeUndefined();
        yield* shortenRefusedChange(cloud, phones);
    })
);

it.effect('a switch is not done while one change cannot be sent', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone } = yield* openFirstSwitched;
        yield* phone.setOffline(true);
        yield* reopenSwitch(cloud, phone);
        yield* phone.edit(TOO_LONG);
        yield* phone.setOffline(false);
        yield* phone.reopen;
        yield* settlePhones(cloud, [phone]);
        expect(readSwitchRecord(cloud)).toContain('"isDone":false');
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'switch'`, 1);
        yield* shortenRefusedChange(cloud, phones);
    })
);

it.effect('a record that the download missed is read on its own', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;
        const [syncId] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'a1-extra'`);

        yield* settlePhones(cloud, [phone]);
        cloud.hiddenNames.add(syncId);
        yield* tablet.sync;
        yield* tablet.sync;
        expect(yield* tablet.zoneLabel).toBe('Personal');
        cloud.hiddenNames.clear();
        yield* tablet.sync;
        yield* expectSwitched(cloud, phones);
    })
);

it.effect.each([
    { change: { schemaVersion: 99 }, status: CloudSyncStatusEnum.UPDATE_REQUIRED },
    { change: { fields: { doc: 'broken' } }, status: CloudSyncStatusEnum.ERROR }
])('a zone with a record this app cannot read never replaces the data: $status', ({ change, status }) =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, before, syncId } = yield* openWithExtraPayment;

        const restoreRecord = yield* switchWithChangedRecord(cloud, phone, syncId, () => change);

        for (let round = 0; round < 3; round += 1) {
            yield* tablet.sync;
            yield* expectUntouched(tablet, before);
            expect(tablet.statuses.at(-1)?.status).toBe(status);
        }

        restoreRecord();
        yield* tablet.reopen;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a phone claims nothing while old records wait, also when the finished zone is gone', () =>
    Effect.gen(function* () {
        const { cloud, phone, tablet } = yield* openFirstSwitched;
        const before = readSwitchRecord(cloud);

        cloud.purge('_a', yield* phone.zoneLabel);
        yield* tablet.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
            VALUES ('Transaction', 'personal', 'waiting', 'Account', 'unknown', '{}')`);
        yield* tablet.sync;
        yield* tablet.sync;
        expect(readSwitchRecord(cloud)).toBe(before);
        expect(tablet.statuses.map(({ status }) => status)).not.toContain(CloudSyncStatusEnum.ERROR);
        yield* tablet.run(`DELETE FROM sync_pending`);
        yield* settlePhones(cloud, [tablet]);
        yield* expectSwitched(cloud, [tablet]);
        expect(yield* tablet.zoneLabel).not.toBe(yield* phone.zoneLabel);
    })
);

it.effect('a phone that cannot move lets another one go first, and forgets nothing of the old family', () =>
    Effect.gen(function* () {
        yield* TestClock.setTime(OPERATED_AT.getTime());

        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;

        yield* phone.run(`INSERT INTO budgets (name, kind, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, instrument_id, sync_id, sync_zone)
            VALUES ('Unknown', 'MAIN', 'MONTHLY', 1, 0, 100, 10, 1, 'unknown', 'household')`);
        phone.store.state = { ...phone.store.state, isHouseholdCleanupPending: true, householdOwnerDisplayName: 'Owner' };
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        expect(phone.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.ERROR);
        expect(phone.store.state).toMatchObject({ isHouseholdCleanupPending: false, householdOwnerDisplayName: 'Owner' });
        yield* settlePhones(cloud, [tablet]);
        yield* expectSwitched(cloud, [tablet]);
        yield* phone.run(`DELETE FROM budgets`);
        yield* phone.reopen;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('events of a stopped engine change nothing', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1']);
        const [phone] = phones;

        yield* settlePhones(cloud, phones);
        yield* phone.startFetch;
        yield* phone.ask(service => service.stopEngine);
        phone.store.state = { ...phone.store.state, stateSerialization: null };
        yield* phone.settle;
        expect(phone.store.state.stateSerialization).toBeNull();
        yield* phone.reopen;
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a claim is not carried out while old records wait', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone] = phones;

        yield* phone.holdSends(true);
        yield* phone.sync;
        yield* phone.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
            VALUES ('Transaction', 'personal', 'waiting', 'Account', 'unknown', '{}')`);
        yield* phone.holdSends(false);
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        expect(phone.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.IDLE);
        expect(readSwitchRecord(cloud)).not.toContain('"claimedAt":0');
        yield* phone.run(`DELETE FROM sync_pending`);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a phone with a change that iCloud refuses still notices that another one took over', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openFirstSwitched;
        yield* phone.setOffline(true);
        yield* reopenSwitch(cloud, phone);
        yield* phone.edit(TOO_LONG);
        yield* TestClock.adjust('8 days');
        yield* tablet.sync;
        yield* tablet.sync;
        yield* phone.setOffline(false);
        yield* phone.reopen;
        yield* phone.sync;
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe(yield* tablet.zoneLabel);
        yield* phone.edit(`UPDATE transactions SET comment = 'Short' WHERE external_id = 'a1-expense'`);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a claim that was given up is made again before the phone moves', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone] = phones;

        phone.calls.isCopyFailing = true;
        yield* phone.sync;
        yield* phone.sync;
        expect(readSwitchRecord(cloud)).toContain('"claimedAt":0');
        phone.calls.isCopyFailing = false;
        cloud.fullAccounts.add('_a');
        yield* phone.reopen;
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        cloud.fullAccounts.clear();
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a phone alone goes on by itself after a full iCloud refused its claim', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1']);
        const [phone] = phones;

        cloud.fullAccounts.add('_a');
        yield* phone.sync;
        yield* phone.sync;
        expect(yield* phone.zoneLabel).toBe('Personal');
        cloud.fullAccounts.clear();
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(phone.statuses.at(-1)).toMatchObject({ isQuotaExceeded: false, status: CloudSyncStatusEnum.IDLE });
    })
);

it.effect('a switch waits until the former family is deleted', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1']);
        const [phone] = phones;

        cloud.ensure('_a', 'Household');
        cloud.isDeleteHeld = true;
        phone.store.state = { ...phone.store.state, isHouseholdCleanupPending: true };
        yield* settlePhones(cloud, phones);
        expect(yield* phone.zoneLabel).toBe('Personal');
        expect(phone.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.IDLE);
        expect(cloud.find('_a', 'switch-v3')).toBeUndefined();
        cloud.isDeleteHeld = false;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(cloud.find('_a', 'Household')).toBeUndefined();
        expect(phone.store.state.isHouseholdCleanupPending).toBe(false);
    })
);

it.effect('a zone with a payment that cannot be written never replaces the data', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, before, syncId } = yield* openWithExtraPayment;

        const restoreRecord = yield* switchWithChangedRecord(cloud, phone, syncId, doc => {
            const broken = doc.replace(/"operatedAt":\d+/u, '"operatedAt":"broken"');

            expect(broken).toContain('broken');

            return { fields: { doc: broken } };
        });

        for (let round = 0; round < 3 && tablet.statuses.at(-1)?.status !== CloudSyncStatusEnum.ERROR; round += 1) {
            yield* tablet.sync;
        }

        yield* expectUntouched(tablet, before);
        expect(tablet.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.ERROR);

        restoreRecord();
        yield* tablet.reopen;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a save that an earlier engine answers late does not count for the newer change', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;
        const edit = (comment: string) => phone.edit(`UPDATE transactions SET comment = '${comment}' WHERE external_id = 'a1-expense'`);

        yield* settlePhones(cloud, phones);
        yield* phone.setNetwork({ isAnsweredAfterStop: true });
        yield* phone.holdSends(true);
        yield* edit('Old');
        yield* phone.act(service => service.drain);
        yield* phone.ask(service => service.stopEngine);
        yield* phone.setNetwork({ isAnsweredAfterStop: false });
        yield* edit('New');
        yield* phone.act(service => service.reconfigure);
        yield* phone.answerLateSaves;
        yield* phone.holdSends(false);
        yield* settlePhones(cloud, phones);
        yield* tablet.expectCount(`transactions WHERE external_id = 'a1-expense' AND comment = 'New'`, 1);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('a conflict that an earlier engine answers late does not bring back an older record', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;
        const edit = (each: CloudPhone, comment: string) =>
            each.edit(`UPDATE transactions SET comment = '${comment}' WHERE external_id = 'a1-expense'`);

        yield* settlePhones(cloud, phones);

        const zoneName = yield* phone.zoneLabel;
        const [recordName] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'a1-expense'`);

        yield* phone.holdSends(true);
        yield* edit(phone, 'Mine');
        yield* phone.act(service => service.drain);
        yield* phone.ask(service => service.stopEngine);
        yield* edit(tablet, 'Second');
        yield* tablet.sync;

        const old = cloud.find('_a', zoneName)?.records.get(recordName);

        yield* edit(tablet, 'Third');
        yield* tablet.sync;
        yield* phone.act(service => service.reconfigure);
        expect(old).toBeDefined();

        if (old !== undefined) {
            const id = { zoneName, ownerName: '__defaultOwner__', recordName, recordType: old.recordType };

            yield* phone.push({
                kind: CloudSyncEventKindEnum.SENT_CHANGES,
                event: {
                    scope: ICloudSyncScope.PRIVATE,
                    savedRecords: [],
                    failedSaves: [
                        {
                            ...id,
                            isRetried: false,
                            code: ICloudErrorCode.SERVER_RECORD_CHANGED,
                            message: '',
                            serverRecord: {
                                ...id,
                                systemFields: `tag-${old.version}`,
                                schemaVersion: old.schemaVersion,
                                encryptedFields: old.fields
                            }
                        }
                    ],
                    deletedRecords: [],
                    failedDeletes: []
                }
            });
        }

        yield* phone.expectCount(`transactions WHERE external_id = 'a1-expense' AND comment = 'Third'`, 1);
        yield* phone.holdSends(false);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
    })
);

it.effect('many changes are on their way together, and payments wait until iCloud has the labels', () =>
    Effect.gen(function* () {
        const { cloud, phone } = yield* openFirstSwitched;
        const [payment] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'a1-expense'`);
        const names = Array.from({ length: 450 }, (_, index) => `tag-${1000 + index}`);

        yield* phone.holdSends(true);
        yield* phone.edit(`UPDATE transactions SET comment = 'Changed' WHERE external_id = 'a1-expense'`);
        yield* phone.run(`INSERT INTO tags (sync_id, title) VALUES ${names.map(name => `('${name}', '${name}')`).join(', ')}`);
        yield* phone.sync;
        expect([...(yield* phone.pendingSaves)].toSorted()).toEqual(names);
        yield* phone.holdSends(false);
        yield* settlePhones(cloud, [phone]);

        const records = cloud.find('_a', yield* phone.zoneLabel)?.records;

        expect(names.filter(name => records?.has(name) !== true)).toEqual([]);
        expect(records?.get(payment)?.fields['doc']).toContain('Changed');
    })
);
