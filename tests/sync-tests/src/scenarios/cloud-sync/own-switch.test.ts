import { HOUSEHOLD_SYNC_ZONE, PRECISION, SyncZoneRoleEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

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

it.effect('the switch stops while something still waits or this phone does not know who I am', () =>
    Effect.gen(function* () {
        const { phone, partner } = yield* openOldFamily;

        yield* phone.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
            VALUES ('Transaction', 'personal', 'waiting', 'accounts', 'unknown', '{}')`);
        expect(yield* Effect.flip(phone.provide(phone.switching.prepare()))).toMatchObject({ reason: 'RECORDS_WAITING' });
        yield* partner.run(`UPDATE settings SET cloud_user_record_name = NULL`);
        expect(yield* Effect.flip(partner.provide(partner.switching.prepare()))).toMatchObject({ reason: 'OWNER_UNKNOWN' });
        yield* partner.expectCount(`accounts WHERE sync_zone = 'household'`, 2);
    })
);

it.effect('the switch keeps shared categories, tags and rules under the same identity for everybody', () =>
    Effect.gen(function* () {
        const { phone, partner, sync } = yield* openOldFamily;
        const labels = `SELECT json_array(sync_id, title) AS value FROM categories WHERE title = 'Shared' AND sync_zone = 'personal'
            UNION ALL SELECT json_array(sync_id, title) FROM tags WHERE title = 'Shared' AND sync_zone = 'personal'
            UNION ALL SELECT json_array(r.sync_id, c.title) FROM rules r INNER JOIN rule_actions a ON a.rule_id = r.id INNER JOIN categories c ON c.id = a.category_id
                WHERE r.sync_zone = 'personal' AND a.sync_zone = 'personal' ORDER BY 1`;

        yield* phone.run(`INSERT INTO categories (title, title_search, icon, sync_id, sync_zone) VALUES ('Shared', 'shared', 'Wallet', 'shared-category', 'household')`);
        yield* phone.run(`INSERT INTO tags (title, title_search, sync_id, sync_zone) VALUES ('Shared', 'shared', 'shared-tag', 'household')`);
        yield* phone.run(`INSERT INTO rules (sync_id, sync_zone) VALUES ('shared-rule', 'household')`);
        yield* phone.run(`INSERT INTO rule_actions (rule_id, type, category_id, sync_id, sync_zone) SELECT r.id, 'SET_CATEGORY', c.id, 'shared-action', 'household'
            FROM rules r, categories c WHERE r.sync_id = 'shared-rule' AND c.sync_id = 'shared-category'`);
        yield* Effect.forEach([phone, partner, phone], sync);
        yield* partner.run(`INSERT INTO categories (title, title_search, icon, sync_id, sync_zone) VALUES ('Shared', 'shared', 'Wallet', 'twin', 'personal')`);
        yield* partner.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'twin') WHERE sync_zone = 'personal'`);

        const [before] = yield* partner.column<number>(`SELECT COUNT(*) AS value FROM transaction_entries WHERE sync_zone = 'personal'`);

        for (const device of [phone, partner]) {
            yield* device.provide(device.switching.prepare());
            expect(yield* device.column(labels)).toEqual(['["shared-category","Shared"]', '["shared-rule","Shared"]', '["shared-tag","Shared"]']);
        }

        expect(before).toBeGreaterThan(0);
        yield* partner.expectCount(
            `transaction_entries e INNER JOIN categories c ON c.id = e.category_id WHERE c.sync_id = 'shared-category'`,
            before
        );
    })
);

it.effect('the switch keeps a repayment whose payment belongs to somebody else', () =>
    Effect.gen(function* () {
        const { phone } = yield* openOldFamily;

        yield* phone.run(`UPDATE accounts SET type = 'DEBT', debt_type = 'BORROWED', target_balance = 50 WHERE title = 'a-mono-to'`);
        yield* phone.run(`INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, sync_id, sync_zone)
            SELECT (SELECT id FROM accounts WHERE title = 'a-mono-to'), id, 'CLOSE', 'TRANSFER', 20, 'repayment', 'personal'
            FROM transactions WHERE external_id = 'b-extra'`);
        yield* phone.refreshBalances;

        const before = yield* balancesOf(phone);

        yield* phone.provide(phone.switching.prepare());
        yield* phone.expectCount(`debt_events WHERE transaction_id IS NULL AND deleted_at IS NULL`, 1);
        yield* phone.refreshBalances;
        expect(yield* balancesOf(phone)).toEqual(before);
    })
);

it.effect('another phone drops an account the first one did not have and keeps what is added meanwhile', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;

        yield* switchFirst(phone);
        yield* tablet.openAccount('only-here');
        yield* tablet.expectCount(`accounts WHERE external_id = 'only-here'`, 1);
        yield* tablet.run(`UPDATE settings SET default_account_id = (SELECT id FROM accounts WHERE external_id = 'only-here')`);
        yield* tablet.provide(tablet.switching.prepare());
        yield* tablet.run(`DELETE FROM sync_outbox`);
        yield* tablet.run(`INSERT INTO transactions (type, title, comment, exchange_rate, sync_id) VALUES ('EXPENSE', '', 'Added meanwhile', 1, 'meanwhile')`);
        yield* tablet.fetch;
        yield* tablet.provide(tablet.switching.removeUnknown);
        yield* tablet.expectCount(`accounts WHERE external_id = 'only-here'`, 0);
        yield* tablet.expectCount('settings WHERE default_account_id IS NULL', 1);
        yield* settleOwnDevices([tablet, phone]);
        expect(yield* phone.column(TITLES)).toContain('Added meanwhile');
        expect(yield* tablet.column(LIVE)).toEqual(yield* phone.column(LIVE));
    })
);

it.effect('a payment added during the switch keeps its amount, its account and its category', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;

        yield* switchFirst(phone);
        yield* tablet.openAccount('only-here');
        yield* tablet.run(`INSERT INTO categories (title, title_search, icon, sync_id) VALUES ('Only here', 'only here', 'Wallet', 'only-category')`);
        yield* tablet.run(`INSERT INTO categories (title, title_search, icon, sync_id) VALUES ('Unused', 'unused', 'Wallet', 'unused')`);
        yield* tablet.provide(tablet.switching.prepare());

        const [accountId] = yield* tablet.column<number>(`SELECT id AS value FROM accounts WHERE external_id = 'only-here'`);

        yield* tablet.seed.bankPairExpense(
            { externalId: 'meanwhile', operatedAt: new Date(Date.UTC(2026, 9, 5)) },
            { accountId, amount: 5 * PRECISION, mccCategoryId: null }
        );
        yield* tablet.refreshBalances;
        yield* tablet.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'only-category')
            WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'meanwhile')`);
        yield* tablet.fetch;
        yield* tablet.provide(tablet.switching.removeUnknown);
        yield* tablet.expectCount(`categories WHERE sync_id = 'unused'`, 0);
        yield* settleOwnDevices([tablet, phone]);

        for (const device of [phone, tablet]) {
            yield* device.expectCount(
                `transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN accounts a ON a.id = e.account_id
                INNER JOIN categories c ON c.id = e.category_id
                WHERE t.external_id = 'meanwhile' AND a.external_id = 'only-here' AND c.sync_id = 'only-category' AND e.amount > 0`,
                1
            );
            yield* device.matchesLedger;
        }
    })
);

it.effect('the switch notices a lost payment on an account whose balance the bank corrects', () =>
    Effect.gen(function* () {
        const { phone } = yield* openOldFamily;

        yield* phone.run(`INSERT INTO bank_syncs (account_id, provider, mode, reconciled_balance, reconciled_at)
            SELECT id, 'MONOBANK', 'FORWARD', 100, 1900000000 FROM accounts WHERE title LIKE 'a-%'`);
        yield* phone.run(`CREATE TEMP TRIGGER lose_payment AFTER DELETE ON sync_record BEGIN DELETE FROM transactions WHERE external_id = 'a-extra'; END`);
        yield* Effect.addFinalizer(() => Effect.orDie(phone.run('DROP TRIGGER lose_payment')));
        expect(yield* Effect.flip(phone.provide(phone.switching.prepare()))).toMatchObject({ reason: 'BALANCE_CHANGED' });
        yield* phone.expectCount(`transactions WHERE external_id = 'a-extra'`, 1);
    })
);

it.effect('a note added before iCloud answers does not bring an old amount or an old tag back', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;
        const amounts = `SELECT json_array(t.comment, e.amount) AS value FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id
            WHERE t.external_id = 'a-extra' ORDER BY 1`;

        yield* switchFirst(phone);
        yield* tablet.run(`INSERT INTO tags (title, title_search, sync_id) VALUES ('Old', 'old', 'old-tag')`);
        yield* tablet.run(`INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, source, sync_id)
            SELECT t.id, g.id, 1, 'USER', 'old-line' FROM transactions t, tags g WHERE t.external_id = 'a-extra' AND g.sync_id = 'old-tag'`);
        yield* phone.run(`UPDATE transaction_entries SET amount = 77 WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'a-extra')`);
        yield* phone.refreshBalances;
        yield* phone.publish();
        yield* tablet.provide(tablet.switching.prepare());
        yield* TestClock.adjust(60000);
        yield* tablet.edit(`UPDATE transactions SET comment = 'New note' WHERE external_id = 'a-extra'`);
        yield* tablet.fetch;
        yield* tablet.provide(tablet.switching.removeUnknown);
        yield* settleOwnDevices([tablet, phone]);

        for (const device of [phone, tablet]) {
            expect(new Set(yield* device.column(amounts))).toEqual(new Set(['["New note",77]']));
            yield* device.expectCount('transaction_tags', 0);
            yield* device.matchesLedger;
        }
    })
);
