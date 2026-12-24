import { buildTestDb, makeTestDbLayer } from '@budgie-at/test-kit';
import { CategorySourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { openDevice, ORDERS, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

import type { Db } from '@budgie/contracts';

type Devices = Effect.Success<ReturnType<typeof startWith>>;
type Device = Devices['phone'];

const shapes = {
    pair: {
        start: startWith(device => [
            device.openAccount('mono-new'),
            device.bank('tx-expense', { mcc: '4829' }),
            device.bank('tx-income', { mcc: '4829', seconds: 5 })
        ]),
        expense: 'tx-expense',
        merge: (device: Device): Effect.Effect<void, unknown, Db> => device.consolidate,
        balances: ['mono-new:-10', 'mono-to:10']
    },
    refund: {
        start: startWith(device => [
            device.openAccount('mono-new'),
            Effect.flatMap(device.accountId(), accountId =>
                device.seed.refundedExpense({ accountId, expenseAmount: 5 * AMOUNT, refundAmounts: [AMOUNT], title: 'StoreX' })
            )
        ]),
        expense: 'rf-expense',
        merge: (device: Device): Effect.Effect<void, unknown, Db> => device.mergeRefund(),
        balances: ['mono-new:-40']
    }
} as const;

const NAMED_BALANCES = `SELECT a.external_id || ':' || (b.amount / 1000000) AS value
    FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id WHERE b.amount <> 0 ORDER BY 1`;

const strictly = (start: ReturnType<typeof startWith>) =>
    Effect.tap(start, ({ cloud }) =>
        Effect.sync(() => {
            cloud.isStrict = true;
        })
    );

const inOrder = ({ phone, tablet }: Devices, first: 'phone' | 'tablet') => (first === 'phone' ? [phone, tablet] : [tablet, phone]);

const uploadInOrder = (devices: Devices, first: 'phone' | 'tablet') =>
    Effect.gen(function* () {
        for (const device of inOrder(devices, first)) {
            yield* device.push;
            yield* devices.phone.pull();
            yield* devices.tablet.pull();
        }
    });

const expectBalances = ({ phone, tablet }: Devices, balances: readonly string[]) =>
    Effect.forEach([phone, tablet], device =>
        Effect.map(device.column<string>(NAMED_BALANCES), actual => void expect(actual).toEqual(balances))
    );

const mergedPair = strictly(shapes.pair.start).pipe(Effect.tap(({ phone, exchange }) => Effect.andThen(phone.consolidate, exchange)));

const firsts = ['phone', 'tablet'] as const;
const LIVE_EXPENSE = `transactions WHERE external_id = 'tx-expense' AND deleted_at IS NULL`;
const inHousehold = (device: Pick<Device, 'run'>) => [
    device.run(`UPDATE sync_outbox SET sync_zone = 'household' WHERE record_type IN ('Account', 'Transaction')`),
    ...['accounts', 'transactions', 'transaction_entries'].map(table => device.run(`UPDATE ${table} SET sync_zone = 'household'`)),
    device.run(`DELETE FROM sync_outbox WHERE sync_zone = 'personal' AND record_type IN ('Account', 'Transaction')`)
];
const optionalReferences = {
    category: {
        name: (device: Device) =>
            Effect.andThen(
                device.seed.category('Sushi'),
                device.save('tx-expense', { category: 'Sushi', source: CategorySourceEnum.USER }, 60)
            ),
        forget: (device: Device) =>
            Effect.andThen(
                device.run(
                    `UPDATE transaction_entries SET category_id = NULL WHERE category_id = (SELECT id FROM categories WHERE title = 'Sushi')`
                ),
                device.deleteCategory('Sushi')
            )
    },
    tag: {
        name: (device: Device) =>
            Effect.andThen(
                device.run(`INSERT INTO tags (title, sync_id) VALUES ('Trip', 'trip')`),
                device.run(
                    `INSERT INTO transaction_tags (transaction_id, tag_id, sync_id) SELECT t.id, g.id, 'trip-tag' FROM transactions t, tags g WHERE t.external_id = 'tx-expense'`
                )
            ),
        forget: (device: Device) => Effect.andThen(device.comment('tx-expense'), device.run(`DELETE FROM tags WHERE title = 'Trip'`))
    }
} as const;
const endings = [
    {
        name: 'removed as a duplicate',
        end: (device: Device) =>
            Effect.andThen(
                device.run(`UPDATE transactions SET deleted_at = unixepoch() WHERE external_id = 'tx-expense'`),
                device.edit(`UPDATE transaction_entries SET deleted_at = unixepoch() WHERE external_id = 'tx-expense'`)
            ),
        from: `transactions WHERE external_id = 'tx-expense'`,
        count: 1
    },
    {
        name: 'deleted, then its account archived',
        end: (device: Device) => Effect.andThen(device.remove('tx-expense'), device.archive('mono-from')),
        from: LIVE_EXPENSE,
        count: 0
    }
] as const;
const reissueRows = (['pair', 'refund'] as const).flatMap(shape =>
    [
        { isMerged: false, edit: 'comment' },
        { isMerged: false, edit: 'merge' },
        { isMerged: true, edit: 'comment' },
        { isMerged: true, edit: 'undo' }
    ].flatMap(row => firsts.map(first => ({ ...row, shape, first })))
);

describe('cloud-sync/conflicts that name something deleted here', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('conflicts', it => {
        it.effect.each(reissueRows)(
            '$shape (merged $isMerged): $edit here, the account replaced and deleted elsewhere, $first uploads first',
            ({ shape, isMerged, edit, first }) =>
                Effect.gen(function* () {
                    const { start, expense, merge, balances } = shapes[shape];
                    const devices = yield* strictly(start);
                    const { phone, tablet, exchange, exchanged } = devices;

                    yield* isMerged ? Effect.andThen(merge(phone), exchange) : Effect.void;
                    yield* edit === 'comment' ? phone.comment(expense) : Effect.void;
                    yield* edit === 'merge' ? merge(phone) : Effect.void;
                    yield* edit === 'undo' ? phone.undo : Effect.void;
                    yield* tablet.reissue('mono-from', 'mono-new');
                    yield* tablet.deleteAccount('mono-from');
                    yield* uploadInOrder(devices, first);
                    yield* exchanged();
                    yield* expectBalances(devices, balances);
                    yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, edit === 'comment' ? 1 : 0);
                })
        );

        it.effect.each(['before', 'after'])(
            'the expense moved elsewhere to an account deleted here, the deletion uploads %s the conflict',
            deletion =>
                Effect.gen(function* () {
                    const devices = yield* strictly(shapes.pair.start);
                    const { phone, tablet, exchanged } = devices;

                    yield* phone.move('tx-expense', 'mono-new');
                    yield* tablet.deleteAccount('mono-new');
                    yield* deletion === 'before' ? tablet.push : Effect.void;
                    yield* tablet.comment('tx-expense');
                    yield* phone.run(`UPDATE transactions SET comment = 'dinner' WHERE external_id = 'tx-expense'`);
                    yield* phone.push;
                    yield* tablet.push;
                    yield* exchanged();
                    yield* expectBalances(devices, ['mono-from:-10', 'mono-to:10']);
                    yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
                })
        );

        it.effect.each(['move', 'deletion'].flatMap(uploaded => [false, true].map(isMerged => ({ uploaded, isMerged }))))(
            'the expense (merged $isMerged) moved elsewhere to an account deleted here, no edit here, the $uploaded uploads first',
            row =>
                Effect.gen(function* () {
                    const devices = yield* strictly(shapes.pair.start);
                    const { phone, tablet, exchange, exchanged } = devices;

                    yield* row.isMerged ? Effect.andThen(phone.consolidate, exchange) : Effect.void;
                    yield* tablet.deleteAccount('mono-new');
                    yield* phone.reissue('mono-from', 'mono-new');
                    yield* phone.comment('tx-expense');
                    yield* row.uploaded === 'move' ? Effect.andThen(phone.push, tablet.push) : Effect.andThen(tablet.push, phone.push);
                    yield* tablet.pull();
                    yield* exchanged();
                    yield* expectBalances(devices, ['mono-from:-10', 'mono-to:10']);
                    yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
                })
        );

        it.effect.each(ORDERS)('counts a merged source once when its account is replaced elsewhere: %j', delivery =>
            Effect.gen(function* () {
                const devices = yield* mergedPair;
                const { phone, tablet, exchanged } = devices;

                yield* phone.comment('tx-expense');
                yield* tablet.reissue('mono-from', 'mono-new');
                yield* tablet.deleteAccount('mono-from');
                yield* tablet.push;
                yield* phone.pull(delivery);
                yield* phone.matchesLedger;
                yield* exchanged();
                yield* expectBalances(devices, ['mono-new:-10', 'mono-to:10']);
            })
        );

        it.effect.each(
            ['personal', 'household'].flatMap(zone =>
                firsts.flatMap(first => ['nothing', 'comment', 'amount'].map(edit => ({ zone, first, edit })))
            )
        )(
            'keeps a transaction deleted that was moved to an account deleted elsewhere ($zone, $first first, $edit edited there)',
            ({ zone, first, edit }) =>
                Effect.gen(function* () {
                    const devices = yield* strictly(
                        startWith(device => [
                            device.openAccount('mono-new'),
                            device.bank('tx-expense'),
                            ...(zone === 'household' ? inHousehold(device) : [])
                        ])
                    );
                    const { phone, tablet, exchange, both } = devices;

                    yield* tablet.deleteAccount('mono-new');
                    yield* edit === 'comment' ? tablet.comment('tx-expense') : Effect.void;
                    yield* edit === 'amount' ? tablet.editAmount('tx-expense') : Effect.void;
                    yield* phone.move('tx-expense', 'mono-new');
                    yield* phone.remove('tx-expense');
                    yield* uploadInOrder(devices, first);
                    yield* exchange;
                    yield* both(device =>
                        Effect.andThen(
                            device.expectCount(LIVE_EXPENSE, 0),
                            Effect.andThen(
                                device.expectState({ balances: [], pending: 0, outbox: [], entriesOfDeleted: 0 }),
                                device.matchesLedger
                            )
                        )
                    );
                })
        );

        it.effect.each(
            (['category', 'tag'] as const).flatMap(reference =>
                firsts.flatMap(first => ['remove', 'amount'].map(edit => ({ reference, first, edit })))
            )
        )('keeps an edit elsewhere ($edit) when its $reference is deleted here, $first uploads first', ({ reference, first, edit }) =>
            Effect.gen(function* () {
                const devices = yield* strictly(startWith(device => [device.bank('tx-expense')]));
                const { phone, tablet, exchange, exchanged } = devices;

                yield* optionalReferences[reference].name(phone);
                yield* exchange;
                yield* optionalReferences[reference].forget(tablet);
                yield* edit === 'remove' ? phone.remove('tx-expense') : phone.editAmount('tx-expense');
                yield* uploadInOrder(devices, first);
                yield* exchanged();
                yield* expectBalances(devices, edit === 'remove' ? [] : ['mono-from:-7']);
            })
        );

        it.effect('uploads an edit after the download when the record waits for a category deleted here', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(startWith(device => [device.bank('tx-expense')]));

                yield* phone.seed.category('Sushi');
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.deleteCategory('Sushi');
                yield* tablet.push;
                yield* phone.save('tx-expense', { category: 'Sushi', source: CategorySourceEnum.USER }, 60);
                yield* phone.push;
                yield* tablet.comment('tx-expense');
                yield* tablet.pullUnfinished;
                yield* tablet.expectCount('sync_pending', 1);
                yield* tablet.push;
                yield* tablet.expectCount('sync_outbox', 1);
                yield* exchanged();
                yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
                yield* phone.expectCount('transaction_entries WHERE category_id IS NOT NULL', 0);
            })
        );

        it.effect('leaves a transaction waiting for an account deleted here alone on an idle download', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* startWith(device => [device.openAccount('mono-new')]);
                const waiting = tablet.column<number>('SELECT id AS value FROM sync_pending');

                yield* tablet.deleteAccount('mono-new');
                yield* tablet.push;
                yield* phone.bank('tx-expense');
                yield* phone.move('tx-expense', 'mono-new');
                yield* phone.push;
                yield* tablet.pull();
                const held = yield* waiting;

                expect(held).toHaveLength(1);
                yield* tablet.pull();
                expect(yield* waiting).toEqual(held);
            })
        );

        it.effect.each(firsts.flatMap(first => ['remove', 'amount'].map(edit => ({ first, edit }))))(
            'keeps an edit of a dividend elsewhere ($edit) when its source account is deleted here, $first uploads first',
            ({ first, edit }) =>
                Effect.gen(function* () {
                    const devices = yield* strictly(shapes.pair.start);
                    const { phone, tablet, exchange, exchanged } = devices;

                    yield* phone.run(
                        `UPDATE transactions SET yield_kind = 'DIVIDEND', yield_source_account_id = ? WHERE external_id = 'tx-income'`,
                        yield* phone.accountId('mono-new')
                    );
                    yield* exchange;
                    yield* tablet.deleteAccount('mono-new');
                    yield* edit === 'remove' ? phone.remove('tx-income') : phone.editAmount('tx-income');
                    yield* uploadInOrder(devices, first);
                    yield* exchanged();
                    yield* expectBalances(devices, edit === 'remove' ? ['mono-from:-10'] : ['mono-from:-10', 'mono-to:7']);
                })
        );

        it.effect.each([
            {
                deleted: 'account',
                name: () => Effect.void,
                forget: (device: Device) => device.deleteAccount('mono-new'),
                edit: (device: Device) => device.move('tx-expense', 'mono-new'),
                balances: ['mono-from:-10', 'mono-to:10']
            },
            ...(['category', 'tag'] as const).map(deleted => ({
                deleted,
                ...optionalReferences[deleted],
                edit: (device: Device) => device.editAmount('tx-expense'),
                balances: ['mono-from:-7', 'mono-to:10']
            }))
        ])('stops uploading when two devices deleted the $deleted', ({ name, forget, edit, balances }) =>
            Effect.gen(function* () {
                const devices = yield* strictly(shapes.pair.start);
                const { phone, tablet, cloud, exchange, exchanged } = devices;
                const laptop = openDevice(yield* Effect.promise(() => buildTestDb()), tablet.database, cloud, 'device-c');

                yield* name(phone);
                yield* exchange;
                yield* laptop.pull();
                yield* forget(tablet);
                yield* forget(laptop);
                yield* edit(phone);
                yield* Effect.all([phone.push, tablet.push, laptop.push, tablet.pull(), laptop.pull()]);

                for (const _round of [1, 2, 3]) {
                    yield* Effect.all([tablet.push, laptop.push, phone.pull(), tablet.pull(), laptop.pull()]);
                }

                expect(yield* Effect.all([phone.push, tablet.push, laptop.push])).toEqual([0, 0, 0]);
                yield* exchanged();
                yield* laptop.pull();
                expect(yield* laptop.state).toEqual(yield* phone.state);
                yield* expectBalances(devices, balances);
            })
        );

        it.effect.each(ORDERS)('restores an archived account whose transactions arrived before it: %j', delivery =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(startWith(device => [device.bank('tx-expense')]));

                yield* phone.archive('mono-from');
                yield* phone.push;
                yield* tablet.startAgain(delivery);
                yield* tablet.restore('mono-from');
                yield* tablet.expectBalances([-AMOUNT]);
                yield* exchanged({ balances: [-AMOUNT] });
            })
        );

        it.effect.each(firsts)('keeps an amount edited here while its account is archived elsewhere, $0 first', first =>
            Effect.gen(function* () {
                const devices = yield* strictly(startWith(device => [device.bank('tx-expense')]));
                const { phone, tablet, exchange, exchanged } = devices;

                yield* tablet.archive('mono-from');
                yield* phone.editAmount('tx-expense');
                yield* uploadInOrder(devices, first);
                yield* exchange;
                yield* tablet.restore('mono-from');
                yield* exchanged({ balances: [-7_000_000] });
            })
        );

        it.effect.each(firsts)('does not delete a restored transaction with its old account, $0 first', first =>
            Effect.gen(function* () {
                const devices = yield* strictly(shapes.pair.start);
                const { phone, tablet, exchanged } = devices;

                yield* phone.archive('mono-from');
                yield* phone.restore('mono-from');
                yield* tablet.reissue('mono-from', 'mono-new');
                yield* tablet.deleteAccount('mono-from');
                yield* uploadInOrder(devices, first);
                yield* exchanged();
                yield* expectBalances(devices, ['mono-new:-10', 'mono-to:10']);
            })
        );

        it.effect('does not delete a transaction archived here that another device moved to a new account', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchange } = yield* strictly(shapes.pair.start);

                yield* phone.archive('mono-from');
                yield* tablet.reissue('mono-from', 'mono-new');
                yield* tablet.deleteAccount('mono-from');
                yield* tablet.push;
                yield* phone.pull({ order: 'reverse', chunkSize: 1 });
                yield* exchange;
                yield* phone.expectCount(LIVE_EXPENSE, 1);
                yield* tablet.expectCount(LIVE_EXPENSE, 1);
            })
        );

        it.effect.each(endings.flatMap(ending => ORDERS.map(delivery => ({ ...ending, delivery }))))(
            'deletes a moved transaction in the cloud only when the user deleted it: $name, $delivery',
            ({ end, delivery, from, count }) =>
                Effect.gen(function* () {
                    const { phone, tablet, exchange } = yield* strictly(shapes.pair.start);

                    yield* end(phone);
                    yield* tablet.reissue('mono-from', 'mono-new');
                    yield* tablet.deleteAccount('mono-from');
                    yield* tablet.push;
                    yield* phone.pull(delivery);
                    yield* exchange;
                    yield* phone.expectCount(from, count);
                    yield* tablet.expectCount(from, count);
                })
        );

        it.effect.each(['upload', 'reverse'] as const)('takes an account that comes back in the same batch, %s', order =>
            Effect.gen(function* () {
                const devices = yield* strictly(shapes.pair.start);
                const { phone, tablet, exchanged } = devices;

                yield* tablet.deleteAccount('mono-new');
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.openAccount('mono-new');
                yield* phone.move('tx-expense', 'mono-new');
                yield* phone.push;
                yield* tablet.pull({ order });
                yield* exchanged();
                yield* expectBalances(devices, ['mono-new:-10', 'mono-to:10']);
            })
        );

        it.effect('keeps waiting in the household zone', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* strictly(
                    startWith(device => [device.openAccount('mono-new'), device.bank('tx-expense'), ...inHousehold(device)])
                );

                yield* tablet.deleteAccount('mono-new');
                yield* phone.move('tx-expense', 'mono-new');
                yield* Effect.all([phone.push, tablet.push, tablet.pull()]);
                yield* tablet.expectState({ pending: 1, outbox: [] });
            })
        );

        it.effect('holds an edit of a merge undone here until its account arrives', () =>
            Effect.gen(function* () {
                const devices = yield* mergedPair;
                const { phone, tablet, exchanged } = devices;

                yield* phone.undo;
                yield* tablet.openAccount('mono-late');
                yield* tablet.reissue('mono-from', 'mono-late');
                yield* tablet.push;
                yield* phone.receive('TRANSFER_PAIR');
                yield* phone.expectState({ pending: 1 });
                yield* phone.pull();
                yield* exchanged();
                yield* expectBalances(devices, ['mono-late:-10', 'mono-to:10']);
            })
        );

        it.effect('does not wait for a merge that was here and is deleted', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchange } = yield* strictly(shapes.pair.start);

                yield* phone.consolidate;
                yield* exchange;
                yield* tablet.apply({
                    records: [],
                    deletions: [{ recordType: 'Transaction', zone: 'personal', recordName: yield* tablet.syncIdOf('TRANSFER_PAIR') }]
                });
                yield* tablet.editAmount('tx-expense');
                yield* phone.comment('tx-expense');
                yield* phone.push;
                yield* tablet.receive('tx-expense');
                yield* tablet.expectState({ pending: 0 });
            })
        );

        it.effect('uploads a merge again when one of its sources is deleted with its account', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchange } = yield* strictly(
                    startWith(device => [
                        Effect.flatMap(Effect.all([device.accountId(), device.accountId('mono-to')]), ([accountId, refundAccountId]) =>
                            device.seed.refundedExpense({
                                accountId,
                                refundAccountId,
                                expenseAmount: 5 * AMOUNT,
                                refundAmounts: [5 * AMOUNT],
                                title: 'StoreX'
                            })
                        ),
                        device.capture(0),
                        device.run(`UPDATE transactions SET external_id = 'capture' WHERE title = 'Coffee Shop'`)
                    ])
                );

                yield* phone.mergeRefund();
                yield* phone.absorb('rf-expense', 'capture', 'REFUND');
                yield* tablet.deleteAccount('mono-to');
                yield* Effect.all([phone.push, tablet.push, phone.pull()]);
                yield* exchange;
                expect(yield* tablet.state).toEqual(yield* phone.state);
            })
        );

        it.effect('returns nothing to a source deleted here after undoing the merge', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchange, exchanged } = yield* strictly(shapes.pair.start);

                yield* phone.consolidate;
                yield* exchange;
                yield* phone.undo;
                yield* phone.remove('tx-expense');
                yield* tablet.editAmount('tx-expense');
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectState({ entriesOfDeleted: 0 });
                yield* exchanged();
            })
        );

        it.effect.each(['never here', 'deleted in the household', 'deleted and waiting'])(
            'keeps waiting for an account that is %s',
            reason =>
                Effect.gen(function* () {
                    const devices = yield* strictly(
                        startWith(device => [
                            device.bank('tx-expense', { mcc: '4829' }),
                            device.bank('tx-income', { mcc: '4829', seconds: 5 })
                        ])
                    );
                    const { phone, tablet, exchanged } = devices;

                    yield* phone.openAccount('mono-late');
                    yield* phone.move('tx-expense', 'mono-late');
                    yield* phone.push;
                    yield* tablet.comment('tx-expense');
                    yield* reason === 'never here'
                        ? Effect.void
                        : tablet.run(
                              `INSERT INTO sync_record (sync_zone, sync_id, record_type) VALUES (?, 'mono-late', 'Deleted')`,
                              reason === 'deleted and waiting' ? 'personal' : 'household'
                          );
                    yield* reason === 'deleted and waiting'
                        ? tablet.run(
                              `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                          VALUES ('personal', 'mono-late', 'Account', 'accounts', 'mono-parent', '{}')`
                          )
                        : Effect.void;
                    yield* tablet.receive('tx-expense');
                    yield* tablet.expectCount(`sync_pending WHERE record_type = 'Transaction'`, 1);
                    yield* tablet.pull();
                    yield* exchanged();
                    yield* expectBalances(devices, ['mono-late:-10', 'mono-to:10']);
                    yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
                })
        );
    });
});
