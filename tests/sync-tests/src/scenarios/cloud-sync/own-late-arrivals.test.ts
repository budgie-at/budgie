import { PRECISION } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { isString } from '@rnw-community/shared';

import { AMOUNT, EDITED_AMOUNT } from '../../harness/cloud/merge-edits';
import { openOwnFamily } from '../../harness/cloud/own-devices';
import { deliver, expectNeverPublished, foldBothWays, syncIdOf, unseenBy } from '../../harness/cloud/own-steps';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const EXPENSE = `(SELECT id FROM transactions WHERE external_id = 'tx-expense')`;
const TAGS = 'SELECT g.title AS value FROM transaction_tags t INNER JOIN tags g ON g.id = t.tag_id ORDER BY 1';
const COMMENT = `SELECT comment AS value FROM transactions WHERE title = 'EXPENSE tx-expense'`;
const storedRecords = (store: 'OWN' | 'FAMILY') =>
    `SELECT json_array(sync_id, payload, system_fields) AS value FROM sync_record WHERE sync_zone = '${store}' ORDER BY sync_id`;
const comment = (text: string) => `UPDATE transactions SET comment = '${text}', updated_by = 'user' WHERE external_id = 'tx-expense'`;
const uploadUnconfirmed = Effect.fnUntraced(function* (device: OwnDevice) {
    yield* device.provide(device.own.absorb());

    return (yield* device.provide(device.own.findUploads(100))).flatMap(upload => {
        const stored = device.zone.save(upload, upload.tag);

        return isString(stored) ? [] : [{ ...stored.record, tag: stored.tag }];
    });
});
const addCategory = (syncId: string) =>
    `INSERT INTO categories (title, icon, sync_id, sync_zone) SELECT '${syncId}', icon, '${syncId}', 'personal' FROM categories LIMIT 1`;
const setCategory = (syncId: string, condition = 'true') =>
    `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = '${syncId}'), category_source = 'USER'
    WHERE transaction_id = ${EXPENSE} AND ${condition}`;

it.effect('an edit of a payment whose new private account has not arrived publishes nothing private', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, settle, published } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.openAccount('private');
        yield* phone.publish();
        yield* phone.move('tx-expense', 'private');
        yield* phone.edit(`UPDATE transactions SET comment = 'secret', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* phone.publish(1);
        yield* phone.edit(`UPDATE accounts SET title = 'Private' WHERE external_id = 'private'`);
        yield* phone.publish();
        yield* tablet.fetchOwn(1);
        yield* tablet.editAmount('tx-expense');
        yield* tablet.edit(`UPDATE transactions SET updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* expectNeverPublished(published, settle, 'secret');
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a comment on a payment of a transfer that arrived in part keeps the transfer', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const income = yield* syncIdOf(phone, 'tx-income');

        yield* phone.insertMerge('transfer', 'tx-expense', 'tx-income');
        yield* phone.publish();
        yield* deliver(
            tablet,
            unseenBy(phone, tablet).filter(({ syncId }) => syncId !== income)
        );
        yield* tablet.edit(`UPDATE transactions SET comment = 'rent', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* settle;
        yield* phone.expectCount("transactions WHERE sync_id = 'transfer' AND deleted_at IS NULL", 1);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('touching a deleted payment does not date its deletion again', () =>
    Effect.gen(function* () {
        const { phone, settle } = yield* openOwnFamily;
        const expense = yield* syncIdOf(phone, 'tx-expense');
        const readGone = () => phone.zone.records.get(expense)?.record.doc['GONE'];

        yield* phone.remove('tx-expense');
        yield* settle;

        const gone = readGone();

        yield* phone.edit(`UPDATE transactions SET comment = 'rent', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        expect(gone?.[0]['isRemoved']).toBe(true);
        expect(readGone()).toEqual(gone);
    })
);

it.effect('a debt link made on both phones goes back to the one that was edited last', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const link = (syncId: string) =>
            `INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, sync_id, sync_zone)
            SELECT account_id, transaction_id, 'OPEN', 'TRANSFER', 1, '${syncId}', 'personal' FROM transaction_entries WHERE transaction_id = ${EXPENSE}`;

        yield* phone.run(link('link-1'));
        yield* phone.publish();
        yield* TestClock.adjust(5000);
        yield* tablet.run(link('link-2'));
        yield* tablet.sync;
        yield* tablet.expectCount("debt_events WHERE sync_id = 'link-2' AND deleted_at IS NULL", 1);
        yield* TestClock.adjust(5000);
        yield* phone.run("UPDATE debt_events SET amount = 2 WHERE sync_id = 'link-1'");
        yield* settle;

        for (const { column } of [phone, tablet]) {
            expect(yield* column('SELECT sync_id AS value FROM debt_events WHERE deleted_at IS NULL')).toEqual(['link-1']);
        }
    })
);

it.effect('sharing can be turned off on a phone that does not know the membership yet', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, family, shared, settle } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* tablet.setFamily(null);
        yield* tablet.share(shared, false);
        yield* tablet.setFamily(family);
        yield* settle;
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
    })
);

it.effect('a shared payment that becomes a half transfer loses its text for the family', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.edit(`UPDATE transactions SET comment = 'secret'`);
        yield* phone.share(shared);
        yield* settle;
        expect(yield* partner.column(`SELECT comment AS value FROM transactions WHERE sync_zone = 'a'`)).toEqual(['secret']);
        yield* phone.convertExpense('tx-expense');
        yield* settle;
        expect(yield* partner.column(`SELECT title || comment AS value FROM transactions WHERE sync_zone = 'a'`)).toEqual(['']);
        yield* partner.expectBalances([-AMOUNT]);
    })
);

it.effect('more than a batch of payments: merges across batches hold, and an un-share takes all of them away', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, settle } = yield* openOwnFamily;
        const count = 1100;

        yield* phone.run(
            `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
            INSERT INTO transactions (sync_id, sync_zone, type, title, operated_at, exchange_rate, external_id, from_account_id, updated_by)
            SELECT printf('many-%04d', i), 'personal', 'EXPENSE', 'Payment', 1790000000 + i, 1, 'many-' || i, a.id, 'rule'
            FROM n, accounts a WHERE a.external_id = 'mono-from'`
        );
        yield* phone.run(
            `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
            SELECT 'line-' || sync_id, 'personal', 'CREDIT', from_account_id, id, ${PRECISION}, 1 FROM transactions WHERE sync_id LIKE 'many-%'`
        );
        yield* phone.absorb('many-1090', 'many-3', 'MANUAL_EXPENSE_DUPLICATE');
        yield* phone.absorb('many-1090', 'many-600', 'MANUAL_EXPENSE_DUPLICATE');
        yield* phone.share(shared);
        yield* settle;
        yield* phone.expectState({ merges: ['MANUAL_EXPENSE_DUPLICATE'], hollow: 0 });
        yield* phone.expectBalances([-AMOUNT - (count - 2) * PRECISION, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
        yield* partner.expectBalances([-AMOUNT - (count - 2) * PRECISION]);
        yield* phone.share(shared, false);
        yield* settle;
        yield* partner.expectCount(`transactions WHERE sync_zone = 'a'`, 0);
    })
);

it.effect('a category or tag of a payment that has not arrived survives edits on the other phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(addCategory('mine'));
        yield* phone.run(`INSERT INTO tags (title, sync_id, sync_zone) VALUES ('mine', 'tag-mine', 'personal')`);
        yield* phone.split('tx-expense', [6, 4]);
        yield* phone.edit(setCategory('mine', `sync_id LIKE '%-1'`));
        yield* phone.run(
            `INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, sync_id, sync_zone)
            SELECT ${EXPENSE}, id, 1, 'link-mine', 'personal' FROM tags WHERE sync_id = 'tag-mine'`
        );
        yield* settle;
        yield* tablet.expectAmounts('tx-expense', [4 * PRECISION, 6 * PRECISION]);
        yield* tablet.edit(`UPDATE transaction_entries SET amount = ${EDITED_AMOUNT} WHERE sync_id LIKE 'split-%-0'`);
        yield* tablet.edit(`UPDATE transactions SET comment = 'lunch', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectAmounts('tx-expense', [4 * PRECISION, EDITED_AMOUNT]);
        expect(yield* phone.categories('tx-expense')).toContain('mine USER');
        expect(yield* phone.column(TAGS)).toEqual(['mine']);
    })
);

it.effect('a category picked by hand replaces one that has not arrived', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(addCategory('mine'));
        yield* phone.edit(setCategory('mine'));
        yield* settle;
        yield* tablet.edit(`UPDATE transaction_entries SET category_id = 3, category_source = 'USER' WHERE transaction_id = ${EXPENSE}`);
        yield* settle;
        expect(yield* phone.categories('tx-expense')).toEqual(yield* tablet.categories('tx-expense'));
        expect(yield* phone.categories('tx-expense')).not.toEqual(['mine USER']);
    })
);

it.effect('a deleted copy of one account leaves the balance of the other one right', () =>
    Effect.gen(function* () {
        const { phone, partner, family, shared, hidden, settle } = yield* openOwnFamily;

        yield* phone.convertExpense('tx-expense');
        yield* phone.share(shared);
        yield* phone.share(hidden);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT, 2 * AMOUNT]);
        family.remove(`a/${shared}`);
        yield* partner.fetch;
        yield* partner.matchesLedger;
        yield* partner.expectBalances([AMOUNT]);
        yield* settle;
        yield* partner.matchesLedger;
        yield* partner.expectBalances([-AMOUNT, 2 * AMOUNT]);
    })
);

it.effect('undoing a double that two phones folded the other way round does not fold it again', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* foldBothWays(phone, tablet, settle);
        yield* phone.undo;
        yield* settle;
        yield* phone.expectState({ merges: [], links: [] });
        yield* phone.expectBalances([-2 * AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a late confirmation of an upload keeps the newer version of the other phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.edit(comment('phone'));

        const uploaded = yield* uploadUnconfirmed(phone);

        expect(uploaded).toHaveLength(1);
        yield* tablet.fetch;
        yield* TestClock.adjust(5000);
        yield* tablet.editAmount('tx-expense');
        yield* tablet.edit(`UPDATE transaction_entries SET category_id = 3, category_source = 'USER' WHERE transaction_id = ${EXPENSE}`);
        yield* tablet.edit(comment('tablet'));
        yield* tablet.publish();
        yield* phone.fetch;
        yield* phone.provide(phone.own.acknowledge(uploaded));
        expect(yield* settle).toBeLessThan(4);

        for (const device of [phone, tablet]) {
            yield* device.expectAmounts('tx-expense', [EDITED_AMOUNT]);
            expect(yield* device.column(COMMENT)).toEqual(['tablet']);
        }

        expect(yield* partner.column(COMMENT)).toEqual(['tablet']);

        expect(yield* phone.column(storedRecords('OWN'))).toEqual(yield* tablet.column(storedRecords('OWN')));
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a late confirmation of an upload replaces an older version received before it', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tablet.edit(comment('tablet'));
        yield* tablet.publish();

        const older = unseenBy(tablet, phone);

        yield* phone.fetch;
        yield* TestClock.adjust(5000);
        yield* phone.edit(comment('phone'));

        const uploaded = yield* uploadUnconfirmed(phone);

        yield* deliver(phone, older);
        yield* phone.provide(phone.own.acknowledge(uploaded));
        yield* phone.expectCount("sync_record WHERE sync_zone = 'WAITING'", 0);
        yield* settle;
        expect(yield* tablet.column(COMMENT)).toEqual(['phone']);
        expect(yield* phone.column(storedRecords('OWN'))).toEqual(yield* tablet.column(storedRecords('OWN')));
    })
);

it.effect('a late confirmation of a family copy ends with the newer copy of the other phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, family, shared, settle } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.edit(comment('phone'));
        yield* phone.provide(phone.own.acknowledge(yield* uploadUnconfirmed(phone)));

        const uploaded = (yield* phone.provide(phone.copies.findUploads(100, () => true))).flatMap(upload => {
            const stored = family.save(upload, upload.tag);

            return isString(stored) ? [] : [{ ...stored.record, tag: stored.tag }];
        });

        expect(uploaded).toHaveLength(1);
        yield* tablet.fetch;
        yield* TestClock.adjust(5000);
        yield* tablet.edit(comment('tablet'));
        yield* tablet.publish();
        yield* phone.fetch;
        yield* phone.provide(phone.copies.acknowledge(uploaded));
        yield* settle;
        expect(yield* partner.column(COMMENT)).toEqual(['tablet']);
        expect(yield* phone.column(storedRecords('FAMILY'))).toEqual(yield* tablet.column(storedRecords('FAMILY')));
    })
);
