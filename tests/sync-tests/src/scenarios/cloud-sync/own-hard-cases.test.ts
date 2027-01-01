import { PRECISION } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { AMOUNT, entriesOf } from '../../harness/cloud/merge-edits';
import { openOwnFamily } from '../../harness/cloud/own-devices';
import {
    ADD_CATEGORY,
    PICK_CATEGORY,
    bankIntoLateAccount,
    deliver,
    publishBeforeAccount,
    runUnsent,
    unseenBy
} from '../../harness/cloud/own-steps';

const EXPENSE = `(SELECT id FROM transactions WHERE external_id = 'tx-expense')`;
const FOREIGN_TEXT = `SELECT title || comment AS value FROM transactions WHERE sync_zone = 'a' ORDER BY 1`;
const addTag = (syncId: string) => `INSERT INTO tags (title, sync_id, sync_zone) VALUES ('${syncId}', '${syncId}', 'personal')`;
const linkTag = (syncId: string) =>
    `INSERT INTO transaction_tags (transaction_id, tag_id, is_primary, sync_id, sync_zone)
    SELECT ${EXPENSE}, id, 1, 'link-${syncId}', 'personal' FROM tags WHERE sync_id = '${syncId}'`;

it.effect('a payment moved from a private to a shared account takes its text along', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.openAccount('private');
        yield* phone.share(shared);
        yield* phone.move('tx-expense', 'private');
        yield* phone.edit(`UPDATE transactions SET comment = 'dinner', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* partner.expectCount(`transactions WHERE sync_zone = 'a'`, 0);
        yield* phone.move('tx-expense', 'mono-from');
        yield* settle;
        expect(yield* partner.column(FOREIGN_TEXT)).toEqual(['EXPENSE tx-expensedinner']);
    })
);

it.effect('a refund whose purchase waits for its account stays a refund, and later edits of it hold', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* publishBeforeAccount(phone, Effect.andThen(phone.move('tx-expense', 'late'), phone.mergeRefund('tx-expense', 'tx-income')));
        yield* tablet.fetchOwn(2);
        yield* tablet.edit(`UPDATE transactions SET comment = 'note', updated_by = 'user' WHERE external_id = 'tx-income'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* settle;
        expect((yield* phone.state).merges).toEqual(['REFUND']);
        expect(yield* phone.column(`SELECT comment AS value FROM transactions WHERE external_id = 'tx-income'`)).toEqual(['note']);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a reconciled account keeps the balance of the bank, on both phones', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(
            `INSERT INTO bank_syncs (account_id, provider, mode, reconciled_balance, reconciled_at)
            SELECT id, 'MONOBANK', 'FORWARD', ${-3 * AMOUNT}, 1900000000 FROM accounts WHERE external_id = 'mono-from'`
        );
        yield* phone.refreshBalances;
        yield* settle;
        yield* phone.expectBalances([-3 * AMOUNT, AMOUNT]);
        yield* tablet.expectBalances([-3 * AMOUNT, AMOUNT]);
        yield* tablet.editAmount('tx-expense');
        yield* settle;
        yield* phone.expectBalances([-3 * AMOUNT, AMOUNT]);
        yield* tablet.expectBalances([-3 * AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a main tag that has not arrived does not end up beside another main tag', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* runUnsent(phone, addTag('first'));
        yield* phone.run(linkTag('first'));
        yield* settle;
        yield* runUnsent(tablet, addTag('second'));
        yield* tablet.edit(linkTag('second'));
        yield* settle;
        yield* runUnsent(phone, addTag('second'));
        yield* runUnsent(tablet, addTag('first'));
        yield* phone.edit(`UPDATE transactions SET comment = 'again' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectCount('transaction_tags', 2);
        yield* tablet.expectCount('transaction_tags', 2);
        yield* tablet.expectCount('transaction_tags WHERE is_primary = 1', 1);
    })
);

it.effect('a payment too large to upload is not overwritten by a download', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOwnFamily;

        yield* tablet.edit(`UPDATE transactions SET comment = printf('%.*c', 950000, 'x') WHERE external_id = 'tx-expense'`);
        yield* phone.editAmount('tx-expense', 7 * PRECISION);
        yield* phone.publish();
        yield* tablet.fetch;
        yield* tablet.expectCount(`transactions WHERE external_id = 'tx-expense' AND length(comment) = 950000`, 1);
        yield* tablet.edit(`UPDATE transactions SET comment = 'short' WHERE external_id = 'tx-expense'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* tablet.expectAmounts('tx-expense', [7 * PRECISION]);
        yield* tablet.expectCount(`transactions WHERE external_id = 'tx-expense' AND comment = 'short'`, 1);
    })
);

it.effect('an amount edited while a payment is too large to upload holds', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tablet.edit(`UPDATE transactions SET comment = printf('%.*c', 950000, 'x') WHERE external_id = 'tx-expense'`);
        yield* tablet.editAmount('tx-expense', 7 * PRECISION);
        yield* phone.edit(`UPDATE transactions SET title = 'renamed', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* phone.publish();
        yield* tablet.fetch;
        yield* tablet.edit(`UPDATE transactions SET comment = 'short', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectAmounts('tx-expense', [7 * PRECISION]);
        yield* phone.expectCount(`transactions WHERE external_id = 'tx-expense' AND comment = 'short' AND title = 'renamed'`, 1);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a payment deleted while it waits for its category does not come back', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* runUnsent(phone, ADD_CATEGORY);
        yield* phone.edit(PICK_CATEGORY);
        yield* settle;
        yield* tablet.expectCount('sync_pending', 1);
        yield* tablet.remove('tx-expense', 'hard');
        yield* tablet.provide(tablet.own.absorb());
        yield* tablet.expectCount('sync_pending', 0);
        yield* settle;
        yield* phone.expectBalances([AMOUNT]);
        yield* tablet.expectBalances([AMOUNT]);
    })
);

it.effect('an account that changes to a stock the other phone does not know arrives with it', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(
            `INSERT INTO instruments (code, name, symbol, type, quote_instrument_id)
            SELECT 'NEWSTOCK', 'New stock', 'NEW', 'EQUITY', id FROM instruments WHERE code = 'USD'`
        );
        yield* phone.edit(
            `UPDATE accounts SET instrument_id = (SELECT id FROM instruments WHERE code = 'NEWSTOCK') WHERE external_id = 'mono-from'`
        );
        yield* settle;
        yield* tablet.expectCount('sync_pending', 0);
        yield* tablet.expectCount(`accounts a INNER JOIN instruments i ON i.id = a.instrument_id WHERE i.code = 'NEWSTOCK'`, 1);
    })
);

it.effect('a refund deleted while its purchase waits for its account does not come back', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* publishBeforeAccount(phone, Effect.andThen(bankIntoLateAccount(phone), phone.mergeRefund('tx-late', 'tx-income')));
        yield* tablet.fetchOwn(2);
        yield* tablet.expectCount('sync_pending', 2);
        yield* tablet.remove('tx-income', 'hard');
        yield* tablet.provide(tablet.own.absorb());
        yield* tablet.fetch;
        yield* tablet.expectState({ merges: [], balances: [-AMOUNT, -AMOUNT] });
        yield* settle;
        yield* phone.expectState({ merges: [], balances: [-AMOUNT, -AMOUNT] });
    })
);

it.effect('a payment that waits for two things names both', () =>
    Effect.gen(function* () {
        const { phone, tablet } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* publishBeforeAccount(
            phone,
            Effect.all([
                bankIntoLateAccount(phone),
                runUnsent(phone, ADD_CATEGORY),
                phone.edit(PICK_CATEGORY.replace('tx-expense', 'tx-income')),
                phone.mergeRefund('tx-late', 'tx-income')
            ])
        );
        yield* tablet.fetchOwn(2);
        yield* tablet.expectCount(`sync_pending WHERE missing_sync_id LIKE 'mine,%'`, 1);
        yield* tablet.fetch;
        yield* tablet.expectCount(`sync_pending WHERE missing_sync_id = 'mine'`, 1);
        expect((yield* tablet.state).merges).toEqual(['REFUND']);
    })
);

it.effect('an undone merge leaves no lines behind on the other phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* settle;
        yield* phone.unmerge('merge-phone');
        yield* settle;
        yield* tablet.expectState({ merges: [], entriesOfDeleted: 0, balances: [-AMOUNT, AMOUNT] });
        yield* phone.expectState({ merges: [], entriesOfDeleted: 0, balances: [-AMOUNT, AMOUNT] });
    })
);

for (const [before, after] of [
    ['zz-old', 'aa-new'],
    ['aa-old', 'zz-new']
]) {
    it.effect(`the bank number of a deleted account goes to the account that takes it over (${before}, ${after})`, () =>
        Effect.gen(function* () {
            const { phone, tablet, settle } = yield* openOwnFamily;
            const addAlias = (syncId: string) =>
                `INSERT INTO account_external_ids (external_id, account_id, sync_id, sync_zone)
            SELECT 'bank-number', id, 'alias-' || sync_id, 'personal' FROM accounts WHERE sync_id = '${syncId}'`;

            yield* phone.openAccount(before);
            yield* phone.run(addAlias(before));
            yield* settle;
            yield* phone.run(`DELETE FROM accounts WHERE sync_id = '${before}'`);
            yield* phone.openAccount(after);
            yield* phone.run(addAlias(after));
            yield* settle;
            expect(
                yield* tablet.column('SELECT a.sync_id AS value FROM account_external_ids x INNER JOIN accounts a ON a.id = x.account_id')
            ).toEqual([after]);
        })
    );
}

it.effect('a payment edited on one phone while the other deletes its account ends the same on both', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* settle;
        yield* phone.bank('tx-other', { seconds: 30 });
        yield* settle;
        yield* phone.deleteAccount('mono-from');
        yield* phone.provide(phone.own.absorb());
        yield* TestClock.adjust(5000);
        yield* tablet.editAmount('tx-other');
        yield* tablet.edit(`UPDATE transactions SET updated_by = 'user' WHERE external_id = 'tx-other'`);
        yield* tablet.bank('tx-offline', { seconds: 40 });
        yield* settle;
        yield* phone.expectCount('sync_pending', 0);

        const payments = `SELECT t.external_id || ' ' || e.amount AS value FROM transactions t
            LEFT JOIN transaction_entries e ON e.transaction_id = t.id WHERE t.external_id <> 'tx-expense' AND t.deleted_at IS NULL ORDER BY 1`;

        expect(yield* phone.column(payments)).toEqual([`tx-income ${AMOUNT}`]);
        expect(yield* tablet.column(payments)).toEqual(yield* phone.column(payments));
    })
);

it.effect('an old expense retyped into a transfer survives when its merge is undone during an edit', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.topUp;
        yield* phone.absorb('top-up', 'tx-income', 'MANUAL_EXPENSE_DUPLICATE');
        yield* phone.run(
            `UPDATE transactions SET external_id = NULL, external_source = NULL, consolidation_type = 'TRANSFER_PAIR', created_at = 1780000000
            WHERE external_id = 'top-up'`
        );
        yield* settle;
        yield* tablet.run(`UPDATE transactions SET consolidation_type = NULL WHERE title = 'Top up'`);
        yield* tablet.run(
            `UPDATE transaction_entries SET transaction_id = original_transaction_id, original_transaction_id = NULL
            WHERE original_transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-income')`
        );
        yield* tablet.edit(`UPDATE transactions SET consolidation_parent_transaction_id = NULL WHERE external_id = 'tx-income'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* TestClock.adjust(5000);
        yield* phone.edit(`UPDATE transactions SET operated_at = operated_at + 60, updated_by = 'user' WHERE title = 'Top up'`);
        yield* settle;
        yield* phone.expectCount(`transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id WHERE t.title = 'Top up'`, 2);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a refund whose own account comes later counts, also when its purchase lost the mark meanwhile', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* publishBeforeAccount(
            phone,
            Effect.all([
                phone.bank('tx-income-late', { seconds: 10 }),
                phone.moveIncome('tx-income-late', 'late'),
                phone.mergeRefund('tx-expense', 'tx-income-late')
            ])
        );
        yield* tablet.fetchOwn(1);
        yield* tablet.expectCount(`sync_pending WHERE missing_sync_id = 'late'`, 1);
        yield* tablet.run(`UPDATE transactions SET consolidation_type = NULL WHERE external_id = 'tx-expense'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* settle;
        expect((yield* phone.state).merges).toEqual(['REFUND']);
        expect(yield* tablet.state).toEqual(yield* phone.state);
        yield* tablet.matchesLedger;
    })
);

it.effect('a deleted bank payment whose amount changes on another phone keeps no lines', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.remove('tx-expense');
        yield* phone.provide(phone.own.absorb());
        yield* TestClock.adjust(5000);
        yield* tablet.editAmount('tx-expense');
        yield* tablet.edit(`UPDATE transactions SET updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectState({ balances: [AMOUNT], entriesOfDeleted: 0 });
        yield* tablet.expectState({ balances: [AMOUNT], entriesOfDeleted: 0 });
    })
);

it.effect('a payment too large to upload is not overwritten when the account it waits for arrives', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* publishBeforeAccount(phone, phone.move('tx-expense', 'late'));
        yield* tablet.fetchOwn(1);
        yield* tablet.expectCount(`sync_pending WHERE missing_sync_id = 'late'`, 1);
        yield* tablet.edit(`UPDATE transactions SET comment = printf('%.*c', 950000, 'x') WHERE external_id = 'tx-expense'`);
        yield* tablet.fetch;
        yield* tablet.expectCount(`transactions WHERE external_id = 'tx-expense' AND length(comment) = 950000`, 1);
        yield* tablet.edit(`UPDATE transactions SET comment = 'short', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectCount(`transactions WHERE external_id = 'tx-expense' AND comment = 'short'`, 1);
        yield* phone.expectCount(`transactions t INNER JOIN accounts a ON a.id = t.from_account_id WHERE a.title = 'Late'`, 1);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

for (const income of ['tx-income', 'tx-income-new']) {
    it.effect(`a merge keeps a payment that waits for its account when its own note is edited (${income})`, () =>
        Effect.gen(function* () {
            const { phone, tablet, settle } = yield* openOwnFamily;

            yield* phone.openAccount('late');
            yield* publishBeforeAccount(
                phone,
                Effect.all([
                    income === 'tx-income-new' ? phone.bank(income) : Effect.void,
                    phone.insertMerge('merge-phone', 'tx-expense', income),
                    phone.edit(
                        `UPDATE transactions SET to_account_id = (SELECT id FROM accounts WHERE external_id = 'late') WHERE external_id = '${income}'`
                    )
                ])
            );

            const records = unseenBy(phone, tablet);

            yield* deliver(
                tablet,
                records.filter(({ recordType }) => recordType === 'Transaction')
            );
            yield* tablet.expectCount(`sync_pending WHERE missing_sync_id = 'late'`, 1);
            yield* tablet.edit(`UPDATE transactions SET comment = 'rent', updated_by = 'user' WHERE sync_id = 'merge-phone'`);
            yield* settle;
            yield* phone.expectCount(`transactions WHERE sync_id = 'merge-phone' AND comment = 'rent'`, 1);
            expect((yield* phone.state).links).toHaveLength(2);
            expect(yield* tablet.state).toEqual(yield* phone.state);
        })
    );
}

it.effect('a bank number that moved to another account stays there when the old account is renamed before its own record arrives', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const owners = 'SELECT a.sync_id AS value FROM account_external_ids x INNER JOIN accounts a ON a.id = x.account_id';

        yield* phone.openAccount('old');
        yield* phone.openAccount('new');
        yield* phone.run(
            `INSERT INTO account_external_ids (external_id, account_id, sync_id, sync_zone)
            SELECT 'bank-number', id, 'alias', 'personal' FROM accounts WHERE sync_id = 'old'`
        );
        yield* settle;
        yield* phone.run(`DELETE FROM account_external_ids`);
        yield* phone.run(
            `INSERT INTO account_external_ids (external_id, account_id, sync_id, sync_zone)
            SELECT 'bank-number', id, 'alias-new', 'personal' FROM accounts WHERE sync_id = 'new'`
        );
        yield* phone.publish();

        const records = unseenBy(phone, tablet);

        yield* deliver(
            tablet,
            records.filter(({ syncId }) => syncId === 'new')
        );
        tablet.seen.own = phone.zone.version;
        expect(yield* tablet.column(owners)).toEqual(['new']);
        yield* tablet.edit(`UPDATE accounts SET title = 'Renamed' WHERE sync_id = 'old'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* phone.edit(`UPDATE accounts SET is_active = 0 WHERE sync_id = 'old'`);
        yield* phone.publish();
        yield* settle;
        expect(yield* tablet.column(owners)).toEqual(['new']);
        expect(yield* phone.column(owners)).toEqual(['new']);
        yield* phone.expectCount(`accounts WHERE sync_id = 'old' AND title = 'Renamed'`, 1);
    })
);

it.effect('a bank number with a quote or a backslash arrives', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, settle } = yield* openOwnFamily;
        const name = 'bank"number\\';

        yield* phone.run(
            `INSERT INTO account_external_ids (external_id, account_id, sync_id, sync_zone)
            SELECT '${name}', id, 'alias', 'personal' FROM accounts WHERE sync_id = '${shared}'`
        );
        yield* settle;
        expect(yield* tablet.column('SELECT external_id AS value FROM account_external_ids')).toEqual([name]);
    })
);

it.effect('the target of a debt and its value in the base currency come from the same phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, settle } = yield* openOwnFamily;
        const target = `SELECT target_balance || ' ' || target_base_exchange_rate || ' ' || target_base_amount AS value FROM accounts
            WHERE sync_id = '${shared}'`;
        const setTarget = (balance: number, rate: number) =>
            `UPDATE accounts SET target_balance = ${balance}, target_base_exchange_rate = ${rate}, target_base_amount = ${balance * rate}
            WHERE sync_id = '${shared}'`;

        yield* phone.run(setTarget(100, 1));
        yield* settle;
        yield* phone.run(setTarget(200, 1));
        yield* tablet.run(setTarget(100, 2));
        yield* settle;
        expect(['200 1.0 200', '100 2.0 200']).toContain((yield* phone.column(target))[0]);
        expect(yield* tablet.column(target)).toEqual(yield* phone.column(target));
    })
);

for (const zone of ['personal', 'household']) {
    it.effect(`a family copy that names the local zone ${zone} changes nothing here`, () =>
        Effect.gen(function* () {
            const { phone, partner, family, shared } = yield* openOwnFamily;
            const before = yield* partner.state;
            const forged = (name: string, recordType: string, value: Readonly<Record<string, string>> | null) =>
                family.save({ name: `${zone}/${name}`, recordType, copy: { value, member: 'forged' }, tag: null }, null);

            forged('member', 'Member', null);
            forged(shared, 'Account', { title: 'Forged', type: 'BANK_ACCOUNT', instrumentCode: 'UAH' });
            yield* partner.fetch;
            yield* phone.fetch;
            family.remove(`${zone}/${shared}`);
            yield* partner.fetch;
            yield* phone.fetch;
            expect(yield* partner.state).toEqual(before);
            yield* phone.expectCount(`accounts WHERE sync_id = '${shared}' AND sync_zone = 'personal' AND title <> 'Forged'`, 1);
            yield* partner.expectCount(`accounts WHERE title = 'Forged'`, 0);
        })
    );
}

for (const isAbsorbedBefore of [false, true]) {
    it.effect(
        `a download keeps a merged payment that cannot be read, when only its merge was marked, absorbed before: ${isAbsorbedBefore}`,
        () =>
            Effect.gen(function* () {
                const { phone, tablet, settle } = yield* openOwnFamily;

                yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
                yield* phone.edit(`UPDATE transactions SET comment = 'old', updated_by = 'user' WHERE external_id = 'tx-expense'`);
                yield* settle;
                yield* phone.run(ADD_CATEGORY);
                yield* phone.run(`UPDATE categories SET sync_id = NULL WHERE id = (SELECT MAX(id) FROM categories)`);
                yield* phone.edit(
                    `UPDATE transaction_entries SET category_id = (SELECT MAX(id) FROM categories), category_source = 'USER' WHERE ${entriesOf('tx-expense')}`
                );
                yield* tablet.edit(`UPDATE transactions SET comment = 'lunch', updated_by = 'user' WHERE external_id = 'tx-expense'`);
                yield* tablet.edit(`UPDATE transaction_entries SET amount = ? WHERE ${entriesOf('tx-expense')}`, 7 * PRECISION);
                yield* tablet.publish();
                yield* isAbsorbedBefore ? phone.provide(phone.own.absorb()) : Effect.void;
                yield* phone.fetch;
                expect(yield* phone.categories('tx-expense')).toEqual(['mine USER']);
                yield* phone.expectCount(`sync_pending WHERE missing_record_type = 'unreadable'`, 1);
                yield* phone.edit(`UPDATE categories SET sync_id = 'late-category' WHERE id = (SELECT MAX(id) FROM categories)`);
                yield* settle;
                yield* phone.expectAmounts('tx-expense', [7 * PRECISION]);
                yield* tablet.expectAmounts('tx-expense', [7 * PRECISION]);
                yield* phone.expectCount(`transactions WHERE external_id = 'tx-expense' AND comment = 'lunch'`, 1);
            })
    );
}
