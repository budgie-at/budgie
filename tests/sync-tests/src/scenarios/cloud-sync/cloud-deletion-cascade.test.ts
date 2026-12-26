import { buildTestDb, makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { openDevice, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';
import { testDb } from '../../harness/scenario/test-db';

const strictly = (start: ReturnType<typeof startWith>) =>
    Effect.tap(start, ({ cloud }) =>
        Effect.sync(() => {
            cloud.isStrict = true;
        })
    );

const pairRows = startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.bank('tx-income', { mcc: '4829', seconds: 5 })]);
const captureRows = startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.capture(60)]);

const merges = [
    { name: 'a transfer pair', start: pairRows, accounts: ['mono-from', 'mono-to'], balances: [-AMOUNT, AMOUNT] },
    { name: 'an absorbed capture', start: captureRows, accounts: ['mono-from'], balances: [-AMOUNT] }
] as const;

const archiveRows = merges.flatMap(merge =>
    merge.accounts.flatMap(account =>
        (['merging device', 'other device'] as const).flatMap(archiver =>
            [true, false].flatMap(isUploaded =>
                (['merging device', 'other device'] as const).flatMap(restorer =>
                    [1, undefined].map(chunkSize => ({ merge, account, archiver, isUploaded, restorer, chunkSize }))
                )
            )
        )
    )
);

const accountRows = ['mono-from', 'mono-to'].flatMap(account =>
    (['the merge is not uploaded', 'the merge is uploaded first', 'both know the merge'] as const).map(order => ({
        account,
        order,
        balances: account === 'mono-from' ? [AMOUNT] : [-AMOUNT]
    }))
);

const ORIGINAL_ENTRIES = `SELECT o.sync_id || ':' || a.external_id || ':' || e.amount || ':' || (e.deleted_at IS NOT NULL) || (o.deleted_at IS NOT NULL) AS value
    FROM transaction_entries e
    INNER JOIN transactions o ON o.id = COALESCE(e.original_transaction_id, e.transaction_id)
    INNER JOIN accounts a ON a.id = e.account_id
    WHERE o.external_id IS NOT NULL OR o.external_source IS NOT NULL ORDER BY 1`;

const softDeletedRows = [
    { merge: merges[0], target: 'source', where: `external_id = 'tx-income'` },
    { merge: merges[0], target: 'canonical', where: `consolidation_type = 'TRANSFER_PAIR'` },
    { merge: merges[1], target: 'source', where: `title = 'Coffee Shop'` },
    { merge: merges[1], target: 'canonical', where: `external_id = 'tx-expense'` }
].flatMap(row =>
    row.merge.accounts.flatMap(account => (['merging device', 'other device'] as const).map(archiver => ({ ...row, account, archiver })))
);

const categoryRows = [false, true].flatMap(isMerged => (['the deletion', 'the assignment'] as const).map(first => ({ isMerged, first })));

describe('cloud-sync/cloud deletions that cascade', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('cascades', it => {
        it.effect.each(archiveRows)(
            '$merge.name: $account archived by the $archiver, uploaded $isUploaded, restored by the $restorer, chunk $chunkSize',
            row =>
                Effect.gen(function* () {
                    const { phone, tablet, exchange, exchanged } = yield* strictly(row.merge.start);
                    const devices = { 'merging device': phone, 'other device': tablet };
                    const delivery = row.chunkSize === undefined ? {} : { chunkSize: row.chunkSize };

                    yield* phone.consolidate;
                    yield* row.isUploaded ? Effect.andThen(phone.push, tablet.pull(delivery)) : Effect.void;
                    yield* devices[row.archiver].archive(row.account);
                    yield* devices[row.archiver].push;
                    yield* (row.archiver === 'merging device' ? tablet : phone).pull(delivery);
                    yield* exchange;
                    yield* devices[row.restorer].restore(row.account);
                    yield* exchange;
                    yield* devices[row.restorer].consolidate;
                    yield* exchanged({ balances: [...row.merge.balances] }, delivery);
                })
        );

        it.effect.each(softDeletedRows)('$merge.name with a soft deleted $target: $account archived and restored by the $archiver', row =>
            Effect.gen(function* () {
                const { phone, tablet, exchange } = yield* strictly(row.merge.start);
                const archiver = row.archiver === 'merging device' ? phone : tablet;

                yield* phone.consolidate;
                yield* phone.push;
                yield* tablet.pull();
                yield* phone.edit(`UPDATE transactions SET deleted_at = 1000 WHERE ${row.where}`);
                yield* exchange;
                const before = yield* phone.column<string>(ORIGINAL_ENTRIES);

                yield* archiver.archive(row.account);
                yield* exchange;
                yield* archiver.restore(row.account);
                yield* exchange;

                expect(yield* phone.column<string>(ORIGINAL_ENTRIES)).toEqual(before);
                expect(yield* tablet.state).toEqual(yield* phone.state);
                yield* phone.matchesLedger;
                yield* tablet.matchesLedger;
                yield* tablet.startAgain();
                expect(yield* tablet.column<string>(ORIGINAL_ENTRIES)).toEqual(before);
            })
        );

        it.effect.each(
            (['the archive', 'the deletion'] as const).flatMap(first =>
                (['before', 'after'] as const).flatMap(restored => (['soft', 'hard'] as const).map(how => ({ first, restored, how })))
            )
        )(
            'leaves no transaction without entries after a $how deletion on an account archived elsewhere, $first uploads first, restored $restored it arrives',
            row =>
                Effect.gen(function* () {
                    const { phone, tablet, exchange, exchanged } = yield* strictly(pairRows);
                    const [leading, trailing] = row.first === 'the archive' ? [phone, tablet] : [tablet, phone];

                    yield* phone.archive('mono-from');
                    yield* tablet.remove('tx-expense', row.how);
                    yield* tablet.run(`UPDATE transactions SET deleted_at = deleted_at + 60 WHERE external_id = 'tx-expense'`);
                    yield* row.restored === 'before' ? phone.restore('mono-from') : Effect.void;
                    yield* leading.push;
                    yield* trailing.push;
                    yield* exchange;
                    yield* row.restored === 'after' ? phone.restore('mono-from') : Effect.void;
                    yield* exchanged();
                })
        );

        it.effect.each(accountRows)('$account deleted elsewhere while $order', row =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(pairRows);

                yield* phone.consolidate;
                yield* row.order === 'both know the merge' ? Effect.andThen(phone.push, tablet.pull()) : Effect.void;
                yield* tablet.deleteAccount(row.account);
                yield* row.order === 'the merge is uploaded first' ? phone.push : Effect.void;
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectBalances(row.balances);
                yield* phone.matchesLedger;
                yield* exchanged({ balances: row.balances, links: [], merges: [] });
            })
        );

        it.effect.each([
            { first: 'the expense', waitingOnFreshDevice: 1 },
            { first: 'the deletion', waitingOnFreshDevice: 0 }
        ])('an expense added on an account deleted elsewhere, $first uploads first', ({ first, waitingOnFreshDevice }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchange } = yield* strictly(startWith(() => []));

                yield* phone.bank('tx-expense', { mcc: '4829' });
                yield* tablet.deleteAccount('mono-from');
                const [leading, trailing] = first === 'the expense' ? [phone, tablet] : [tablet, phone];

                yield* leading.push;
                yield* trailing.pull();
                yield* exchange;
                yield* phone.expectState({ balances: [], outbox: [] });
                yield* tablet.expectState({ balances: [], outbox: [] });
                yield* tablet.startAgain();
                yield* tablet.expectState({ balances: [], outbox: [], pending: waitingOnFreshDevice });
                yield* tablet.matchesLedger;
            })
        );

        it.effect.each(['mono-from', 'mono-to'])('a transfer unknown to the device that deletes %s', account =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* strictly(startWith(() => []));

                yield* phone.bank('tx-expense', { mcc: '4829' });
                yield* phone.run(
                    `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                    SELECT 'transfer-debit', sync_zone, 'DEBIT', ?, transaction_id, amount, 1 FROM transaction_entries`,
                    yield* phone.accountId('mono-to')
                );
                yield* phone.edit(`UPDATE transactions SET type = 'TRANSFER', to_account_id = ?`, yield* phone.accountId('mono-to'));
                yield* phone.expectBalances([-AMOUNT, AMOUNT]);
                yield* tablet.deleteAccount(account);
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectCount('transactions', 0);
                yield* phone.matchesLedger;
            })
        );

        it.effect.each(['before', 'after'])('an expense moved off an account deleted elsewhere arrives %s the receiver uploads', arrival =>
            Effect.gen(function* () {
                const { phone, tablet, cloud } = yield* strictly(startWith(() => []));
                const third = openDevice(yield* Effect.promise(() => buildTestDb()), testDb, cloud, 'device-c');
                const devices = [phone, tablet, third];

                yield* tablet.bank('tx-expense', { mcc: '4829' });
                yield* tablet.push;
                yield* third.pull();
                yield* tablet.move('tx-expense', 'mono-to');
                yield* phone.deleteAccount('mono-from');
                yield* phone.push;
                yield* third.pull();
                yield* arrival === 'before'
                    ? Effect.all([tablet.push, third.pull(), third.push])
                    : Effect.all([third.push, tablet.push, third.pull()]);
                yield* Effect.forEach([1, 2, 3, 4], () => Effect.forEach(devices, device => Effect.andThen(device.push, device.pull())), {
                    discard: true
                });

                for (const device of devices) {
                    yield* device.expectBalances([-AMOUNT]);
                    yield* device.expectState({ pending: 0, outbox: [] });
                    yield* device.matchesLedger;
                }

                yield* third.startAgain();
                yield* third.expectBalances([-AMOUNT]);
            })
        );

        it.effect.each(categoryRows)('a category deleted elsewhere while assigned (merged $isMerged), $first uploads first', row =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(
                    startWith(device => [
                        device.bank('tx-expense', { mcc: '4829' }),
                        device.bank('tx-income', { mcc: '4829', seconds: 5 }),
                        device.seed.category('Custom')
                    ])
                );

                yield* row.isMerged ? phone.consolidate : Effect.void;
                yield* phone.edit(
                    `UPDATE transaction_entries SET category_source = 'USER',
                        category_id = (SELECT id FROM categories WHERE title = 'Custom')
                    WHERE COALESCE(original_transaction_id, transaction_id) = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`
                );
                yield* tablet.deleteCategory('Custom');
                const [first, second] = row.first === 'the deletion' ? [tablet, phone] : [phone, tablet];

                yield* first.push;
                yield* second.pull();
                yield* exchanged({ balances: [-AMOUNT, AMOUNT] });
            })
        );

        it.effect.each(
            [
                { table: 'comment_embeddings', values: { comment: 'x' } },
                { table: 'merchant_embeddings', values: { title: 'x' } },
                { table: 'default_category_translations', values: { language: 'en', title: 'x' } }
            ].flatMap(row => (['elsewhere', 'here'] as const).map(deleted => ({ ...row, deleted })))
        )('a category with learned $table deleted $deleted', ({ table, values, deleted }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(startWith(device => [device.seed.category('Custom')]));
                const literals = Object.values(values).map(value => `'${value}'`);

                yield* phone.run(
                    `INSERT INTO ${table} (category_id, ${Object.keys(values).join(', ')}) SELECT id, ${literals.join(', ')} FROM categories WHERE title = 'Custom'`
                );
                yield* (deleted === 'here' ? phone : tablet).deleteCategory('Custom');
                yield* exchanged();
                yield* phone.expectCount(`categories WHERE title = 'Custom'`, 0);
                yield* phone.expectCount(`${table} WHERE category_id NOT IN (SELECT id FROM categories)`, 0);
            })
        );

        it.effect('the default account deleted elsewhere, with a later change in the next batch', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(pairRows);

                yield* phone.run(`UPDATE settings SET default_account_id = (SELECT id FROM accounts WHERE external_id = 'mono-from')`);
                yield* tablet.deleteAccount('mono-from');
                yield* tablet.push;
                yield* tablet.comment('tx-income');
                yield* tablet.push;
                yield* phone.pull({ chunkSize: 1 });
                yield* phone.expectCount('settings WHERE default_account_id IS NOT NULL', 0);
                yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
                yield* exchanged({ balances: [AMOUNT] });
            })
        );

        it.effect.each(
            (['the expense', 'its account', 'the debt'] as const).flatMap(target =>
                (['the debt', 'the deletion'] as const).map(first => ({ target, first }))
            )
        )('updates the debt balance when $target is deleted elsewhere, $first uploads first', ({ target, first }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchange, exchanged } = yield* strictly(
                    startWith(device => [
                        device.bank('tx-expense'),
                        device.openAccount('bob'),
                        device.run(`UPDATE accounts SET type = 'DEBT' WHERE external_id = 'bob'`)
                    ])
                );

                yield* phone.edit(
                    `INSERT INTO debt_events (sync_id, sync_zone, debt_account_id, transaction_id, transaction_entry_id, direction, source, amount)
                    SELECT 'debt', sync_zone, (SELECT id FROM accounts WHERE external_id = 'bob'), transaction_id, id, 'OPEN', 'MANUAL', amount FROM transaction_entries`
                );
                yield* first === 'the debt' || target === 'the debt' ? exchange : Effect.void;
                yield* target === 'the expense' ? tablet.remove('tx-expense', 'hard') : Effect.void;
                yield* target === 'its account' ? tablet.deleteAccount('mono-from') : Effect.void;
                yield* target === 'the debt' ? tablet.edit('DELETE FROM debt_events') : Effect.void;
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.matchesLedger;
                yield* exchanged({ balances: target === 'the debt' ? [-AMOUNT] : [] });
            })
        );

        it.effect.each(
            (['no refund', 'the kept refund', 'the lost refund', 'both refunds'] as const).flatMap(known =>
                (['phone', 'tablet'] as const).map(first => ({ known, first }))
            )
        )('an account deletion takes one refund of two while the other device knows $known, the $first uploads first', ({ known, first }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchange, exchanged } = yield* strictly(
                    startWith(device => [
                        Effect.flatMap(device.accountId(), accountId =>
                            device.seed.refundedExpense({
                                accountId,
                                expenseAmount: 5 * AMOUNT,
                                refundAmounts: [AMOUNT, 2 * AMOUNT],
                                title: 'StoreX'
                            })
                        ),
                        Effect.flatMap(device.accountId('mono-to'), id =>
                            Effect.andThen(
                                device.run(
                                    `UPDATE transaction_entries SET account_id = ? WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'rf-refund-1')`,
                                    id
                                ),
                                device.edit(`UPDATE transactions SET to_account_id = ? WHERE external_id = 'rf-refund-1'`, id)
                            )
                        )
                    ])
                );
                const refunds = known === 'the lost refund' ? ['rf-refund-1', 'rf-refund-0'] : ['rf-refund-0', 'rf-refund-1'];

                yield* phone.mergeRefund('rf-expense', refunds[0]);
                yield* known === 'no refund' ? Effect.void : exchange;
                yield* phone.mergeRefund('rf-expense', refunds[1]);
                yield* known === 'both refunds' ? exchange : Effect.void;
                yield* tablet.deleteAccount('mono-to');
                yield* first === 'phone' ? phone.push : Effect.void;
                yield* tablet.push;
                yield* phone.pull();
                yield* exchanged({ balances: [-4 * AMOUNT] });
            })
        );
    });
});
