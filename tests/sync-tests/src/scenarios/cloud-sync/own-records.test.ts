import { CategorySourceEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { AMOUNT, EDITED_AMOUNT } from '../../harness/cloud/merge-edits';
import { openOwnFamily, settleOwnDevices } from '../../harness/cloud/own-devices';
import { expectNeverPublished, foldBothWays, publishBeforeAccount } from '../../harness/cloud/own-steps';

const COMMENTS = `SELECT COALESCE(comment, '') AS value FROM transactions WHERE deleted_at IS NULL ORDER BY external_id`;

it.effect('edits of different parts on two phones both hold', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tablet.editAmount('tx-expense');
        yield* phone.edit(`UPDATE transactions SET comment = 'lunch', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
        expect(yield* phone.column(COMMENTS)).toEqual(['lunch', '']);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a category picked by hand beats a later automatic one', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const setCategory = (id: number, source: CategorySourceEnum) =>
            `UPDATE transaction_entries SET category_id = ${id}, category_source = '${source}'
            WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`;

        yield* phone.edit(setCategory(3, CategorySourceEnum.USER));
        yield* phone.publish(1, true);
        yield* TestClock.adjust(5000);
        yield* tablet.edit(setCategory(4, CategorySourceEnum.AI));
        yield* settle;
        expect(yield* tablet.categories('tx-expense')).toEqual(yield* phone.categories('tx-expense'));
        expect(yield* tablet.column(`SELECT category_id AS value FROM transaction_entries WHERE category_id IS NOT NULL`)).toEqual([3]);
    })
);

it.effect('two phones make the same transfer offline, and undoing it on one undoes it on both', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* TestClock.adjust(1000);
        yield* tablet.insertMerge('merge-tablet', 'tx-expense', 'tx-income');
        yield* settle;
        yield* phone.expectState({ merges: ['TRANSFER_PAIR'], hollow: 0 });
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
        yield* tablet.undo;
        yield* settle;
        yield* phone.expectState({ merges: [], links: [] });
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a payment deleted on one phone while the other merges it stays deleted, and the rest stands alone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* tablet.remove('tx-expense');
        yield* settle;
        yield* phone.expectState({ merges: [], links: [], hollow: 0 });
        yield* phone.expectBalances([AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('the family sees a shared account, only its half of a transfer and never the private text', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, hidden, settle, everything, published } = yield* openOwnFamily;
        const texts = `SELECT title || ':' || COALESCE(comment, '') AS value FROM transactions WHERE sync_zone = 'a' AND deleted_at IS NULL`;

        yield* phone.edit(`UPDATE transactions SET comment = 'secret'`);
        yield* phone.share(shared);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
        expect(yield* partner.column(texts)).toEqual([expect.stringContaining('secret')]);
        expect(published()).not.toContain(hidden);
        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* phone.run(
            `UPDATE transaction_entries SET exchange_rate = 0.0243, operation_amount = 2430243, base_amount = 2430244 WHERE sync_id = 'merge-phone-CREDIT'`
        );
        yield* phone.run(`UPDATE transactions SET external_source = 'MONOBANK' WHERE sync_id = 'merge-phone'`);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
        expect(yield* partner.column(texts)).toEqual([':']);
        expect(published()).not.toContain('0.0243');
        expect(published()).not.toContain('243024');
        expect(everything()).not.toContain('MONOBANK');
        expect(published()).not.toContain(hidden);
        expect(everything()).not.toContain('secret');
        yield* phone.share(shared, false);
        yield* settle;
        yield* partner.expectCount(`transactions WHERE sync_zone = 'a'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
    })
);

it.effect('a phone that missed the un-share does not publish again', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, settle, published } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.share(shared, false);
        yield* phone.edit(`UPDATE transactions SET comment = 'secret'`);
        yield* phone.publish(1);
        yield* tablet.edit(`UPDATE transactions SET comment = 'late secret'`);
        yield* tablet.publish();
        yield* expectNeverPublished(published, settle, 'secret');
    })
);

it.effect('who leaves keeps their books, disappears for the others, and shares nothing after joining again', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, family, shared, settle, everything } = yield* openOwnFamily;

        yield* partner.seed.account({ title: 'Partner', externalId: 'partner' });
        yield* settle;

        const [account] = yield* partner.column<string>(`SELECT sync_id AS value FROM accounts WHERE sync_zone = 'personal'`);

        yield* partner.share(account);
        yield* phone.share(shared);
        yield* settle;
        yield* tablet.expectCount(`accounts WHERE sync_zone = 'b'`, 1);
        yield* partner.leave;
        yield* settleOwnDevices([phone, tablet]);
        yield* tablet.expectCount(`accounts WHERE sync_zone = 'b'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'personal'`, 1);
        yield* partner.join(family);
        yield* settle;
        yield* tablet.expectCount(`accounts WHERE sync_zone = 'b'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 1);
        expect(everything()).not.toContain(account);
    })
);

it.effect('two phones pair the same income with different expenses: one pair holds, the other expense stands alone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.bank('tx-expense-2', { seconds: 9 });
        yield* settle;
        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* tablet.insertMerge('merge-tablet', 'tx-expense-2', 'tx-income');
        yield* settle;
        yield* phone.expectState({ merges: ['TRANSFER_PAIR'], hollow: 0 });
        yield* phone.expectBalances([-2 * AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('two phones fold a double the other way round: one payment is left', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* foldBothWays(phone, tablet, settle);
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        yield* phone.expectState({ hollow: 0, merges: ['MANUAL_EXPENSE_DUPLICATE'] });
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a private note waits while the un-share before it is not uploaded yet', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, hidden, settle, published } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* tablet.share(hidden);
        yield* tablet.publish();
        yield* phone.share(shared, false);
        yield* phone.edit(`UPDATE transactions SET comment = 'secret' WHERE external_id = 'tx-expense'`);
        yield* phone.publish(Number.MAX_SAFE_INTEGER, true);
        yield* tablet.publish();
        yield* expectNeverPublished(published, settle, 'secret');
    })
);

it.effect('a payment that arrives before its account waits for it', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* phone.edit(`UPDATE accounts SET sync_zone = 'personal' WHERE external_id = 'late'`);
        yield* publishBeforeAccount(phone, phone.move('tx-expense', 'late'));
        yield* tablet.fetchOwn(1);
        yield* tablet.fetchOwn(1);
        yield* tablet.expectBalances([-AMOUNT, AMOUNT]);
        yield* settle;
        yield* tablet.expectState({ pending: 0 });
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('an account shared again after half of its un-share was uploaded comes back with its payments', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.share(shared, false);
        expect(yield* phone.publish(2)).toBe(2);
        yield* partner.fetch;
        expect(phone.zone.records.get('sharing')?.record.doc[shared]?.[0]).toEqual({});
        expect(yield* phone.provide(phone.copies.findUploads(10, () => true))).toHaveLength(1);
        yield* phone.share(shared);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
    })
);

it.effect('a new membership empties the copies of the old one', () =>
    Effect.gen(function* () {
        const { phone, partner, family, shared, settle, everything } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        expect(everything()).toContain('expense');
        family.remove('a/member');
        yield* settle;
        expect(everything()).not.toContain('expense');
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
    })
);

it.effect('a category that has not arrived yet is not taken for a removed one', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(
            `INSERT INTO categories (title, icon, sync_id, sync_zone) SELECT 'Mine', icon, 'mine', 'personal' FROM categories LIMIT 1`
        );
        yield* phone.edit(
            `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'mine'), category_source = 'USER'`
        );
        yield* settle;
        yield* tablet.editAmount('tx-expense');
        yield* tablet.edit(`UPDATE transactions SET comment = 'lunch', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        expect(yield* phone.categories('tx-expense')).toEqual(['Mine USER']);
        yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
    })
);

it.effect('a dividend on a shared account does not name the private fund it comes from', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle, everything } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* phone.edit(
            `UPDATE transactions SET title = 'Secret fund', fund_account_id = (SELECT id FROM accounts WHERE external_id = 'mono-to')
            WHERE external_id = 'tx-expense'`
        );
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
        expect(everything()).not.toContain('Secret fund');
    })
);
