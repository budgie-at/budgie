import { HouseholdShareService } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, PRECISION, SyncZoneRoleEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import { openOwnDevices, settleOwnDevices } from '../../harness/cloud/own-devices';
import { LIVE } from '../../harness/cloud/own-program-checks';
import { onShareDevice, prepareDevice, pullAll, uploadDevice } from '../../harness/cloud/share-harness';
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
    yield* device.run(
        `INSERT INTO categories (title, title_search, icon, sync_id) VALUES ('Own ${person}', 'own ${person}', 'Wallet', 'category-${person}')`
    );
    yield* device.run(`UPDATE transaction_entries SET category_id = (SELECT MAX(id) FROM categories), category_source = 'USER'`);
    yield* device.refreshBalances;
});

const openOldFamily = Effect.gen(function* () {
    const devices = yield* openOwnDevices(['a1', 'a2', 'b1']);
    const [phone, tablet, partner] = devices;
    const household = new FakeCloudTransport();
    const phoneCloud = new FakeCloudTransport();
    const partnerCloud = new FakeCloudTransport();
    const cloudsOf = ({ person }: OwnDevice) => ({ personal: person === 'a' ? phoneCloud : partnerCloud, household, userName: person });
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

const switchFirst = (device: OwnDevice) => Effect.andThen(device.provide(device.switching.addToZone([])), device.publish());

const addCategory = (device: OwnDevice, syncId: string, title: string, parentSyncId = '', zone = 'personal') =>
    device.run(
        `INSERT INTO categories (title, icon, sync_id, sync_zone, parent_id)
        VALUES (?1, 'Wallet', ?2, ?4, (SELECT id FROM categories WHERE sync_id = ?3 AND sync_zone = ?4))`,
        title,
        syncId,
        parentSyncId,
        zone
    );

const zoneOf = (device: OwnDevice) => device.zone.changesSince(0).records;

const switchNext = (device: OwnDevice) => device.provide(device.switching.replaceWithZone(zoneOf(device)));

const balancesOf = (device: OwnDevice) =>
    Effect.map(device.column<string>(BALANCES), rows => rows.filter(row => row.startsWith(`["${device.person}-`)));

it.effect('the switch keeps what is mine on every phone and leaves the rest to its owner', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner } = yield* openOldFamily;
        const devices = [phone, tablet, partner];
        const before = yield* Effect.forEach([phone, partner], balancesOf);

        yield* switchFirst(phone);
        yield* switchNext(tablet);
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

        yield* partner.run(
            `UPDATE sync_record SET payload = json_remove(payload, '$.encryptedFields.ownerId') WHERE sync_zone = 'household'`
        );
        expect(yield* Effect.flip(partner.provide(partner.switching.addToZone([])))).toMatchObject({ reason: 'OWNER_UNKNOWN' });
        expect(yield* partner.column(rows)).toEqual(before);
    })
);

it.effect('after a restore iCloud wins, and what it does not know is added', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;

        yield* switchFirst(phone);
        yield* tablet.edit(`UPDATE transactions SET comment = 'Old note' WHERE external_id = 'a-expense'`);
        yield* tablet.run(
            `INSERT INTO transactions (type, title, comment, exchange_rate, sync_id) VALUES ('EXPENSE', '', 'Only in the backup', 1, 'backup')`
        );
        yield* phone.edit(`UPDATE transactions SET comment = 'New note' WHERE external_id = 'a-expense'`);
        yield* phone.edit(`UPDATE transactions SET deleted_at = 5 WHERE external_id = 'a-extra'`);
        yield* phone.publish();
        yield* tablet.provide(tablet.switching.addToZone(zoneOf(tablet)));
        yield* settleOwnDevices([tablet, phone]);
        expect(yield* tablet.column(TITLES)).toContain('Only in the backup');
        expect(yield* tablet.column(TITLES)).toContain('New note');
        expect(yield* tablet.column(TITLES)).not.toContain('a-extra');
        expect(yield* phone.column(LIVE)).toEqual(yield* tablet.column(LIVE));
    })
);

it.effect('a restored backup does not bring back a merge that was undone, and keeps one that iCloud never saw', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;

        yield* phone.unmerge('a-merge');
        yield* phone.refreshBalances;

        const before = yield* balancesOf(phone);

        yield* switchFirst(phone);
        yield* tablet.expectCount(`transactions WHERE sync_id = 'a-merge'`, 1);

        const [accountId] = yield* tablet.column<number>(`SELECT id AS value FROM accounts WHERE title = 'a-mono-from'`);
        const input = { accountId, amount: 5 * PRECISION, mccCategoryId: null };

        yield* tablet.seed.bankPairExpense({ externalId: 'only-expense', operatedAt: new Date(Date.UTC(2026, 9, 5)) }, input);
        yield* tablet.seed.bankPairIncome({ externalId: 'only-income', operatedAt: new Date(Date.UTC(2026, 9, 5)) }, input);
        yield* tablet.insertMerge('only-merge', 'only-expense', 'only-income');
        yield* tablet.provide(tablet.switching.addToZone(zoneOf(tablet)));
        yield* settleOwnDevices([tablet, phone]);

        for (const device of [phone, tablet]) {
            yield* device.expectCount(`transactions WHERE sync_id = 'a-merge'`, 0);
            yield* device.expectCount(`transactions WHERE sync_id = 'only-merge' AND deleted_at IS NULL`, 1);
            yield* device.matchesLedger;
        }

        expect(yield* balancesOf(tablet)).toEqual(before);
    })
);

it.effect('the switch stops while something still waits or this phone does not know who I am', () =>
    Effect.gen(function* () {
        const { phone, partner } = yield* openOldFamily;

        yield* phone.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
            VALUES ('Transaction', 'personal', 'waiting', 'accounts', 'unknown', '{}')`);
        expect(yield* Effect.flip(phone.provide(phone.switching.addToZone([])))).toMatchObject({ reason: 'RECORDS_WAITING' });
        yield* partner.run(`UPDATE settings SET cloud_user_record_name = NULL`);
        expect(yield* Effect.flip(partner.provide(partner.switching.addToZone([])))).toMatchObject({ reason: 'OWNER_UNKNOWN' });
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

        yield* phone.run(
            `INSERT INTO categories (title, title_search, icon, sync_id, sync_zone) VALUES ('Shared', 'shared', 'Wallet', 'shared-category', 'household')`
        );
        yield* phone.run(
            `INSERT INTO tags (title, title_search, sync_id, sync_zone) VALUES ('Shared', 'shared', 'shared-tag', 'household')`
        );
        yield* phone.run(`INSERT INTO rules (sync_id, sync_zone) VALUES ('shared-rule', 'household')`);
        yield* phone.run(`INSERT INTO rule_actions (rule_id, type, category_id, sync_id, sync_zone) SELECT r.id, 'SET_CATEGORY', c.id, 'shared-action', 'household'
            FROM rules r, categories c WHERE r.sync_id = 'shared-rule' AND c.sync_id = 'shared-category'`);
        yield* Effect.forEach([phone, partner, phone], sync);
        yield* partner.run(
            `INSERT INTO categories (title, title_search, icon, sync_id, sync_zone) VALUES ('Shared', 'shared', 'Wallet', 'twin', 'personal')`
        );
        yield* partner.run(
            `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'twin') WHERE sync_zone = 'personal'`
        );

        const [before] = yield* partner.column<number>(`SELECT COUNT(*) AS value FROM transaction_entries WHERE sync_zone = 'personal'`);

        for (const device of [phone, partner]) {
            yield* device.provide(device.switching.addToZone([]));
            expect(yield* device.column(labels)).toEqual([
                '["shared-category","Shared"]',
                '["shared-rule","Shared"]',
                '["shared-tag","Shared"]'
            ]);
        }

        expect(before).toBeGreaterThan(0);
        yield* partner.expectCount(
            `transaction_entries e INNER JOIN categories c ON c.id = e.category_id WHERE c.sync_id = 'shared-category'`,
            before
        );
    })
);

it.effect('sharing and the switch keep categories with the same title under different parents apart', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, sync } = yield* openOldFamily;
        const readLabels = (device: OwnDevice) =>
            device.column<string>(`SELECT concat_ws(' ', t.external_id, parent.title, c.title) AS value FROM transaction_entries e
                INNER JOIN transactions t ON t.id = COALESCE(e.original_transaction_id, e.transaction_id)
                INNER JOIN categories c ON c.id = e.category_id INNER JOIN categories parent ON parent.id = c.parent_id
            UNION ALL SELECT concat_ws(' ', l.limit_amount, parent.title, c.title) FROM budget_category_limits l
                INNER JOIN categories c ON c.id = l.category_id INNER JOIN categories parent ON parent.id = c.parent_id ORDER BY 1`);
        const limits = ['10 Car Insurance', '20 House Insurance'];
        const labels = [...limits, 'a-expense Car Insurance', 'a-extra House Insurance', 'a-income House Insurance'];
        const before = yield* balancesOf(phone);

        for (const title of ['Car', 'House']) {
            yield* addCategory(phone, title, title);
            yield* addCategory(phone, `insurance-${title}`, 'Insurance', title);
        }

        for (const [externalId, title] of [
            ['a-expense', 'Car'],
            ['a-extra', 'House'],
            ['a-income', 'House']
        ]) {
            yield* phone.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'insurance-${title}')
                WHERE COALESCE(original_transaction_id, transaction_id) = (SELECT id FROM transactions WHERE external_id = '${externalId}')`);
        }

        yield* phone.run(`INSERT INTO budgets (name, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, instrument_id, sync_id)
            VALUES ('Family', 'MONTHLY', 1, 0, 100, 10, 1, 'family-budget')`);
        yield* phone.run(`INSERT INTO budget_category_limits (budget_id, category_id, limit_amount, sync_id)
            SELECT b.id, c.id, CASE c.sync_id WHEN 'insurance-Car' THEN 10 ELSE 20 END, 'limit-' || c.sync_id FROM budgets b, categories c WHERE c.title = 'Insurance'`);

        const [budgetId] = yield* phone.column<number>('SELECT id AS value FROM budgets');

        yield* onShareDevice(
            phone.database,
            Effect.flatMap(HouseholdShareService, service => Effect.andThen(service.reconcile(), service.shareBudget(budgetId)))
        );
        yield* Effect.forEach([phone, tablet, partner], sync);
        expect(yield* Effect.forEach([phone, tablet], readLabels)).toEqual([labels, labels]);
        expect(yield* readLabels(partner)).toEqual([...limits, 'a-expense Car Insurance', 'a-extra House Insurance']);
        yield* Effect.forEach([phone, partner], device =>
            device.expectCount(`categories WHERE title = 'Insurance' AND is_default = 0 AND sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`, 2)
        );

        yield* switchFirst(phone);
        yield* switchNext(tablet);

        for (const device of [phone, tablet]) {
            expect(yield* readLabels(device)).toEqual(labels);
            expect(yield* balancesOf(device)).toEqual(before);
            yield* device.expectCount(`categories WHERE title = 'Insurance' AND is_default = 0`, 2);
            yield* device.expectCount(`categories WHERE title IN ('Car', 'House')`, 2);
        }
    })
);

it.effect('the switch takes a shared category for an own one only when title and parent match', () =>
    Effect.gen(function* () {
        const { partner } = yield* openOldFamily;
        const [seed] = yield* partner.column<string>('SELECT sync_id AS value FROM categories WHERE is_default = 1 ORDER BY id LIMIT 1');

        yield* partner.run(
            `INSERT INTO categories (title, icon, sync_id, sync_zone, is_default) SELECT title, icon, sync_id, 'household', 1 FROM categories WHERE sync_id = ?`,
            seed
        );

        for (const [syncId, title, parent = '', zone = 'personal'] of [
            ['food', 'Food'],
            ['food-other', 'Other', 'food'],
            ['home', 'Home'],
            ['home-other', 'Other', 'home'],
            ['seed-other', 'Other', seed],
            ['other', 'Other'],
            ['shared-home', 'Home', '', HOUSEHOLD_SYNC_ZONE],
            ['shared-home-other', 'Other', 'shared-home', HOUSEHOLD_SYNC_ZONE],
            ['shared-seed-other', 'Other', seed, HOUSEHOLD_SYNC_ZONE],
            ['shared-other', 'Other', '', HOUSEHOLD_SYNC_ZONE]
        ]) {
            yield* addCategory(partner, syncId, title, parent, zone);
        }

        yield* partner.provide(partner.switching.addToZone([]));
        expect(
            yield* partner.column(`SELECT c.sync_id || ' < ' || COALESCE(parent.sync_id, '') AS value FROM categories c
                LEFT JOIN categories parent ON parent.id = c.parent_id WHERE c.title = 'Other' AND c.is_default = 0 ORDER BY 1`)
        ).toEqual(['food-other < food', 'shared-home-other < shared-home', 'shared-other < ', `shared-seed-other < ${seed}`]);
        yield* partner.expectCount(`categories WHERE title = 'Home'`, 1);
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

        yield* phone.provide(phone.switching.addToZone([]));
        yield* phone.expectCount(`debt_events WHERE transaction_id IS NULL AND deleted_at IS NULL`, 1);
        yield* phone.refreshBalances;
        expect(yield* balancesOf(phone)).toEqual(before);
    })
);

it.effect('the switch notices a lost payment on an account whose balance the bank corrects', () =>
    Effect.gen(function* () {
        const { phone } = yield* openOldFamily;

        yield* phone.run(`INSERT INTO bank_syncs (account_id, provider, mode, reconciled_balance, reconciled_at)
            SELECT id, 'MONOBANK', 'FORWARD', 100, 1900000000 FROM accounts WHERE title LIKE 'a-%'`);
        yield* phone.run(
            `CREATE TEMP TRIGGER lose_payment AFTER DELETE ON sync_record BEGIN DELETE FROM transactions WHERE external_id = 'a-extra'; END`
        );
        yield* Effect.addFinalizer(() => Effect.orDie(phone.run('DROP TRIGGER lose_payment')));
        expect(yield* Effect.flip(phone.provide(phone.switching.addToZone([])))).toMatchObject({ reason: 'BALANCE_CHANGED' });
        yield* phone.expectCount(`transactions WHERE external_id = 'a-extra'`, 1);
    })
);

it.effect('another phone gets exactly what the first one had', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOldFamily;

        yield* switchFirst(phone);
        yield* phone.run(
            `UPDATE transaction_entries SET amount = 77 WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'a-extra')`
        );
        yield* phone.refreshBalances;
        yield* phone.publish();
        yield* tablet.openAccount('only-here');
        yield* tablet.run(`UPDATE settings SET default_account_id = (SELECT id FROM accounts WHERE external_id = 'only-here')`);

        const [accountId] = yield* tablet.column<number>(`SELECT id AS value FROM accounts WHERE external_id = 'only-here'`);

        yield* tablet.seed.bankPairExpense(
            { externalId: 'only-payment', operatedAt: new Date(Date.UTC(2026, 9, 5)) },
            { accountId, amount: 5 * PRECISION, mccCategoryId: null }
        );
        yield* tablet.run(
            `INSERT INTO categories (title, title_search, icon, sync_id) VALUES ('Only here', 'only here', 'Wallet', 'only-category')`
        );
        yield* tablet.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'only-category')`);
        yield* tablet.run(`INSERT INTO tags (title, title_search, sync_id) VALUES ('Old', 'old', 'old-tag')`);
        yield* tablet.run(`INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, source, sync_id)
            SELECT t.id, g.id, 1, 'USER', 'old-line' FROM transactions t, tags g WHERE t.external_id = 'a-extra' AND g.sync_id = 'old-tag'`);
        yield* tablet.edit(`UPDATE transactions SET comment = 'Old note' WHERE external_id = 'a-extra'`);
        yield* tablet.run(`DELETE FROM transactions WHERE external_id = 'a-income'`);
        yield* tablet.refreshBalances;
        yield* tablet.run(`INSERT INTO bank_syncs (account_id, provider, mode, reconciled_balance, reconciled_at)
            SELECT a.id, 'MONOBANK', 'FORWARD', b.amount, 1900000000 FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id
            WHERE a.title LIKE 'a-%' AND a.sync_zone = 'personal'`);
        yield* switchNext(tablet);

        for (const query of [
            LIVE,
            TITLES,
            BALANCES,
            `SELECT sync_id AS value FROM categories UNION ALL SELECT sync_id FROM tags ORDER BY 1`
        ]) {
            expect(yield* tablet.column(query)).toEqual(yield* phone.column(query));
        }

        yield* tablet.expectCount('settings WHERE default_account_id IS NULL', 1);
        yield* tablet.matchesLedger;
        yield* tablet.publish();
        expect(yield* phone.column(LIVE)).toEqual(yield* tablet.column(LIVE));
        expect(yield* settleOwnDevices([tablet, phone])).toBe(1);
    })
);
