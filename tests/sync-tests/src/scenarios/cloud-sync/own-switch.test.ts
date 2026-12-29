import { HOUSEHOLD_SYNC_ZONE, PRECISION, SyncZoneRoleEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import { openOwnDevices, settleOwnDevices } from '../../harness/cloud/own-devices';
import { LIVE } from '../../harness/cloud/own-program-checks';
import { prepareDevice, pullAll, uploadDevice } from '../../harness/cloud/share-harness';
import { shareAccount } from '../../harness/cloud/share-tests-shared';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const BALANCES = `SELECT json_array(a.title, b.amount) AS value FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id ORDER BY 1`;
const TITLES = `SELECT COALESCE(NULLIF(comment, ''), external_id) AS value FROM transactions WHERE deleted_at IS NULL ORDER BY 1`;

const seedPerson = Effect.fnUntraced(function* (device: OwnDevice) {
    const { person } = device;

    yield* device.seed.accountPair(null);
    yield* device.bank(`${person}-expense`);
    yield* device.bank(`${person}-income`, { seconds: 5 });
    yield* device.bank(`${person}-extra`, { seconds: 90 });
    yield* device.insertMerge(`${person}-merge`, `${person}-expense`, `${person}-income`);
    yield* device.run(`UPDATE accounts SET title = '${person}-' || external_id, title_search = '${person}-' || external_id,
        external_id = '${person}-' || external_id`);
    yield* device.run(`INSERT INTO categories (title, title_search, icon, sync_id) VALUES ('Own ${person}', 'own ${person}', 'Wallet', 'category-${person}')`);
    yield* device.run(`UPDATE transaction_entries SET category_id = (SELECT MAX(id) FROM categories), category_source = 'USER'`);
    yield* device.refreshBalances;
});

const openOldFamily = Effect.gen(function* () {
    const devices = yield* openOwnDevices(['a1', 'a2', 'b1']);
    const [phone, tablet, partner] = devices;
    const household = new FakeCloudTransport();
    const personal = { a: new FakeCloudTransport(), b: new FakeCloudTransport() };
    const cloudsOf = ({ person }: OwnDevice) => ({ personal: person === 'a' ? personal.a : personal.b, household, userName: person });
    const sync = (device: OwnDevice) =>
        Effect.gen(function* () {
            yield* pullAll(device.database, cloudsOf(device), device.name);
            yield* uploadDevice(device.database, cloudsOf(device));
        });

    for (const device of devices) {
        yield* prepareDevice(device.database, device.person === 'a' ? SyncZoneRoleEnum.OWNER : SyncZoneRoleEnum.PARTICIPANT);
        yield* device.run('UPDATE settings SET cloud_user_record_name = ?', device.person);
    }

    yield* seedPerson(phone);
    yield* seedPerson(partner);

    for (const device of [phone, partner]) {
        const [accountId] = yield* device.column<number>('SELECT MIN(id) AS value FROM accounts');

        yield* shareAccount(device.database, accountId);
    }

    for (const device of [phone, partner, tablet, phone, partner, tablet]) {
        yield* sync(device);
    }

    const [sourceAccountId] = yield* phone.column<number>(`SELECT id AS value FROM accounts WHERE title = 'a-mono-from'`);
    const [targetAccountId] = yield* phone.column<number>(`SELECT id AS value FROM accounts WHERE title LIKE 'b-%'`);

    yield* phone.seed.directTransfer({
        exchangeRate: 1,
        operatedAt: new Date(0),
        sourceAccountId,
        sourceAmount: 3 * PRECISION,
        sourceEntryExchangeRate: 1,
        targetAccountId,
        targetAmount: 3 * PRECISION,
        toIban: null,
        title: 'Pocket money'
    });
    yield* phone.refreshBalances;
    yield* Effect.forEach(devices, sync);

    yield* tablet.expectCount('accounts', 3);
    yield* partner.expectCount(`accounts WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`, 2);

    return { phone, tablet, partner, sync };
});

const switchFirst = (device: OwnDevice) =>
    device.provide(
        Effect.andThen(
            Effect.andThen(device.switching.prepare(), device.switching.keepUnknown),
            device.publish()
        )
    );

const receiveEverything = (device: OwnDevice) => device.provide(device.own.receive(device.zone.changesSince(0).records));

const balancesOf = (device: OwnDevice) =>
    Effect.map(device.column<string>(BALANCES), rows => rows.filter(row => row.startsWith(`["${device.person}-`)));

it.effect('the switch keeps what is mine on every phone and leaves the rest to its owner', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner } = yield* openOldFamily;
        const devices = [phone, tablet, partner];
        const before = yield* Effect.forEach([phone, partner], balancesOf);

        yield* switchFirst(phone);
        yield* tablet.provide(tablet.switching.prepare());
        yield* tablet.fetch;
        yield* tablet.provide(tablet.switching.removeUnknown);
        yield* switchFirst(partner);
        expect(yield* settleOwnDevices(devices)).toBeLessThan(4);

        for (const device of devices) {
            yield* device.expectCount(`transactions WHERE sync_zone <> 'personal'`, 0);
            yield* device.expectCount(`accounts WHERE sync_zone <> 'personal' OR title NOT LIKE '${device.person}-%'`, 0);
            yield* device.expectCount('transactions WHERE deleted_at IS NULL', 5);
            yield* device.expectCount(`transactions WHERE type = 'TRANSFER' AND (from_account_id IS NULL) <> (to_account_id IS NULL)`, 1);
            yield* device.matchesLedger;
        }

        expect(yield* tablet.column(LIVE)).toEqual(yield* phone.column(LIVE));
        expect(yield* Effect.forEach([phone, partner], balancesOf)).toEqual(before);
        expect(yield* tablet.column(BALANCES)).toEqual(before[0]);
    })
);

it.effect('the switch stops and changes nothing while the owner of an account is unknown', () =>
    Effect.gen(function* () {
        const { partner } = yield* openOldFamily;
        const rows = `SELECT json_array(sync_id, sync_zone) AS value FROM transactions UNION ALL SELECT json_array(sync_id, sync_zone) FROM accounts ORDER BY 1`;
        const before = yield* partner.column(rows);

        yield* partner.run(`UPDATE sync_record SET payload = json_remove(payload, '$.encryptedFields.ownerId') WHERE sync_zone = 'household'`);
        expect(yield* Effect.flip(partner.provide(partner.switching.prepare()))).toMatchObject({ reason: 'OWNER_UNKNOWN' });
        expect(yield* partner.column(rows)).toEqual(before);
    })
);

it.effect('after a restore iCloud wins, and what it does not know is added', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;

        yield* switchFirst(phone);
        yield* tablet.provide(tablet.switching.prepare());
        yield* tablet.edit(`UPDATE transactions SET comment = 'Old note' WHERE external_id = 'a-expense'`);
        yield* tablet.run(`INSERT INTO transactions (type, title, comment, exchange_rate, sync_id) VALUES ('EXPENSE', '', 'Only in the backup', 1, 'backup')`);
        yield* phone.edit(`UPDATE transactions SET comment = 'New note' WHERE external_id = 'a-expense'`);
        yield* phone.edit(`UPDATE transactions SET deleted_at = 5 WHERE external_id = 'a-extra'`);
        yield* phone.publish();
        yield* tablet.provide(tablet.switching.prepare());
        yield* receiveEverything(tablet);
        yield* tablet.provide(tablet.switching.keepUnknown);
        yield* settleOwnDevices([tablet, phone]);
        expect(yield* tablet.column(TITLES)).toContain('Only in the backup');
        expect(yield* tablet.column(TITLES)).toContain('New note');
        expect(yield* tablet.column(TITLES)).not.toContain('a-extra');
        expect(yield* phone.column(LIVE)).toEqual(yield* tablet.column(LIVE));
    })
);
