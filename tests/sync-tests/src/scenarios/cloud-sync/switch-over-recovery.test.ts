import {
    CloudSyncEventKindEnum,
    CloudSyncLineageChoiceEnum,
    CloudSyncStatusEnum,
    ICloudSyncScope,
    ICloudZoneChangeReason
} from '@budgie/cloud-sync';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { docZones, expectSwitched, openCloudPhones, openOldPhones, seedPhone, settlePhones } from '../../harness/cloud/cloud-phones';
import { LIVE } from '../../harness/cloud/own-program-checks';

import type { CloudPhone } from '../../harness/cloud/cloud-phones';

const openSwitched = Effect.gen(function* () {
    const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);

    yield* settlePhones(cloud, phones);

    return { cloud, phones, phone: phones[0], tablet: phones[1], zoneName: yield* phones[0].zoneLabel };
});

const turnOn = (phone: CloudPhone) =>
    Effect.andThen(
        phone.run('UPDATE settings SET cloud_sync_enabled = 1'),
        phone.act(service => service.reconfigure)
    );

it.effect('a backup restored with sync on takes what iCloud has and adds what only the backup has', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, zoneName } = yield* openSwitched;

        yield* tablet.edit(`UPDATE transactions SET comment = 'Old note' WHERE external_id = 'a1-expense'`);
        yield* settlePhones(cloud, phones);
        yield* tablet.setOffline(true);
        yield* tablet.bank('a1-expense-only', { seconds: 700 });
        yield* tablet.edit(`UPDATE transactions SET title = 'Only in the backup' WHERE external_id = 'a1-income'`);
        yield* phone.edit(`UPDATE transactions SET comment = 'New note' WHERE external_id = 'a1-expense'`);
        yield* phone.edit(`UPDATE transactions SET deleted_at = 5 WHERE external_id = 'a1-extra'`);
        yield* phone.sync;
        yield* tablet.setOffline(false);
        yield* tablet.restoreBackup;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(yield* phone.zoneLabel).toBe(zoneName);

        for (const each of phones) {
            yield* each.expectCount(`transactions WHERE external_id = 'a1-expense-only' AND deleted_at IS NULL`, 1);
            yield* each.expectCount(`transactions WHERE comment = 'New note'`, 1);
            yield* each.expectCount(`transactions WHERE external_id = 'a1-extra' AND deleted_at IS NULL`, 0);
        }
    })
);

it.effect('a backup from before the switch keeps what only it has', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'a2']);
        const [phone, tablet] = phones;

        yield* tablet.setOffline(true);
        yield* tablet.bank('a1-expense-only', { seconds: 700 });
        yield* settlePhones(cloud, [phone]);
        yield* tablet.setOffline(false);
        yield* tablet.restoreBackup;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        yield* phone.expectCount(`transactions WHERE external_id = 'a1-expense-only' AND deleted_at IS NULL`, 1);
    })
);

it.effect('a backup that names a zone nobody uses any more takes the current one', () =>
    Effect.gen(function* () {
        const { cloud, phones, tablet, zoneName } = yield* openSwitched;

        cloud.ensure('_a', 'personal-v3-left');
        yield* tablet.run(`UPDATE sync_zone_registry SET zone_name = 'personal-v3-left' WHERE zone_label = 'personal'`);
        yield* tablet.restoreBackup;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(yield* tablet.zoneLabel).toBe(zoneName);
    })
);

it.effect('sync stops when the zone is deleted, and turning it on again writes everything to a new zone', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, zoneName } = yield* openSwitched;
        const before = yield* phone.column(LIVE);

        cloud.drop('_a', zoneName);
        yield* phone.sync;
        yield* tablet.sync;

        for (const each of phones) {
            yield* each.expectCount('settings WHERE cloud_sync_enabled = 1', 0);
            expect(yield* each.zoneLabel).toBe('personal-v3-lost');
            expect(yield* each.column(LIVE)).toEqual(before);
        }

        expect(docZones(cloud)).toEqual([]);
        yield* turnOn(phone);
        yield* turnOn(tablet);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(yield* phone.zoneLabel).not.toBe(zoneName);
        expect(yield* tablet.column(LIVE)).toEqual(before);
        expect([phone.calls.safetyCopies, tablet.calls.safetyCopies]).toEqual([1, 1]);
    })
);

it.effect('a reset of the encryption key writes everything to a new zone without a question', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, zoneName } = yield* openSwitched;
        const before = yield* phone.column(LIVE);

        for (const lost of [zoneName, 'switch-v3', 'Personal']) {
            cloud.purge('_a', lost);
        }

        for (const each of phones) {
            yield* each.push({
                kind: CloudSyncEventKindEnum.ZONE_CHANGE,
                event: {
                    scope: ICloudSyncScope.PRIVATE,
                    modified: [],
                    deleted: [{ zoneName, ownerName: '__defaultOwner__', reason: ICloudZoneChangeReason.ENCRYPTED_DATA_RESET }]
                }
            });
        }

        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        expect(yield* phone.zoneLabel).not.toBe(zoneName);
        expect(yield* phones[1].column(LIVE)).toEqual(before);
    })
);

it.effect.each([
    { choice: CloudSyncLineageChoiceEnum.USE_ICLOUD_DATA, isOldZone: false },
    { choice: CloudSyncLineageChoiceEnum.USE_ICLOUD_DATA, isOldZone: true },
    { choice: CloudSyncLineageChoiceEnum.KEEP_THIS_DEVICE, isOldZone: false }
])('a phone with other data still asks first, and does what was chosen: $choice, knows another zone: $isOldZone', ({ choice, isOldZone }) =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openCloudPhones(['a1', 'a2']);
        const [phone, tablet] = phones;

        yield* Effect.forEach(phones, seedPhone);
        yield* tablet.run(`UPDATE settings SET lineage_id = 'other'`);
        yield* phone.open;
        yield* settlePhones(cloud, [phone]);
        cloud.purge('_a', 'Personal');

        if (isOldZone) {
            cloud.ensure('_a', 'personal-v3-old');
            yield* tablet.run(`INSERT INTO sync_zone_registry (zone_label, zone_name, owner_name, database_scope, role)
                    VALUES ('personal', 'personal-v3-old', '__defaultOwner__', 'PRIVATE', 'OWNER')`);
        }

        const [inCloud, onTablet] = [yield* phone.column(LIVE), yield* tablet.column(LIVE)];

        yield* tablet.open;
        expect(tablet.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.LINEAGE_CONFLICT);
        expect(yield* tablet.column(LIVE)).toEqual(onTablet);
        yield* tablet.act(service => service.resolveLineageConflict(choice));
        yield* settlePhones(cloud, [tablet]);
        yield* expectSwitched(cloud, [tablet]);
        expect(yield* tablet.column(LIVE)).toEqual(choice === CloudSyncLineageChoiceEnum.USE_ICLOUD_DATA ? inCloud : onTablet);
        yield* phone.sync;
        expect(yield* phone.column(LIVE)).toEqual(inCloud);
    })
);

it.effect('a restored backup does not bring back a merge that was undone after it', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openSwitched;

        yield* phone.insertMerge('a1-merge', 'a1-expense', 'a1-income');
        yield* phone.refreshBalances;
        yield* settlePhones(cloud, phones);
        yield* tablet.expectCount(`transactions WHERE sync_id = 'a1-merge'`, 1);
        yield* tablet.setOffline(true);
        yield* phone.unmerge('a1-merge');
        yield* phone.refreshBalances;
        yield* phone.sync;
        yield* tablet.setOffline(false);
        yield* tablet.restoreBackup;
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        yield* phone.expectCount(`transactions WHERE sync_id = 'a1-merge' AND deleted_at IS NULL`, 0);
    })
);

it.effect('a record that cannot be read is shown and read again once it is repaired', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, zoneName } = yield* openSwitched;
        const [syncId] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'a1-expense'`);
        const { stateSerialization } = tablet.store.state;

        yield* phone.edit(`UPDATE transactions SET comment = 'Repaired' WHERE external_id = 'a1-expense'`);
        yield* phone.sync;

        const records = cloud.find('_a', zoneName)?.records;
        const record = records?.get(syncId);

        if (record !== undefined) {
            records?.set(syncId, { ...record, fields: { doc: 'broken' } });
        }

        yield* tablet.sync;
        yield* tablet.edit(`UPDATE transactions SET title = 'Tablet' WHERE external_id = 'a1-expense'`);
        yield* tablet.sync;
        expect(tablet.store.state.stateSerialization).toBe(stateSerialization);
        expect(tablet.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.ERROR);

        if (record !== undefined) {
            records?.set(syncId, record);
        }

        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, phones);
        yield* tablet.expectCount(`transactions WHERE comment = 'Repaired' AND title = 'Tablet'`, 1);
    })
);
