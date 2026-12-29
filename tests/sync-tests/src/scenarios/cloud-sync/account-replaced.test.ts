import { buildTestDb, makeTestDbLayer } from '@budgie-at/test-kit';
import { PRECISION } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';

import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { openDevice, ORDERS, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT, editsOf } from '../../harness/cloud/merge-edits';

import type { FakeCloudDeliveryOptionsInterface } from '../../harness/cloud/fake-cloud-delivery-options.interface';
import type { Db } from '@budgie/contracts';

type Device = ReturnType<typeof openDevice>;
type Devices = Effect.Success<ReturnType<typeof startWith>>;

const NAMED_BALANCES = `SELECT a.external_id || ':' || (b.amount / 1000000) AS value
    FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id WHERE b.amount <> 0 ORDER BY 1`;

const startExpense = startWith(device => [device.openAccount('mono-new'), device.bank('tx-expense')]);
const startTransfer = startWith(device => [
    device.openAccount('mono-new'),
    Effect.flatMap(Effect.all([device.accountId(), device.accountId('mono-to')]), ([sourceAccountId, targetAccountId]) =>
        device.seed.directTransfer({
            sourceAccountId,
            targetAccountId,
            sourceAmount: AMOUNT,
            targetAmount: AMOUNT,
            exchangeRate: 1,
            sourceEntryExchangeRate: 1,
            operatedAt: OPERATED_AT,
            toIban: null
        })
    ),
    device.run(`UPDATE transactions SET external_id = 'tx-expense'`)
]);
const startPair = startWith(device => [
    device.openAccount('mono-new'),
    device.bank('tx-expense', { mcc: '4829' }),
    device.bank('tx-income', { mcc: '4829', seconds: 5 })
]);
const seedRefund = (device: ReturnType<typeof editsOf>, refundTo: string) =>
    Effect.gen(function* () {
        yield* device.seed.refundedExpense({
            accountId: yield* device.accountId(),
            refundAccountId: yield* device.accountId(refundTo),
            expenseAmount: 5 * AMOUNT,
            refundAmounts: [AMOUNT],
            title: 'StoreX'
        });
        yield* device.refresh;
    });
const split = (device: Device) => device.split('tx-expense', [6, 4]);
const shapes = [
    { name: 'a split', start: startExpense, edit: split, balances: ['mono-new:-10'], rate: 1, kept: null },
    {
        name: 'an amount of a split',
        start: startExpense.pipe(Effect.tap(({ phone, exchange }) => Effect.andThen(split(phone), exchange))),
        edit: (device: Device) => device.save('tx-expense', { amounts: [5, 4] }, 60),
        balances: ['mono-new:-10'],
        rate: 1,
        kept: { balances: ['mono-new:-9'], rate: 1 }
    },
    {
        name: 'the amount of a transfer',
        start: startTransfer,
        edit: (device: Device) =>
            Effect.andThen(device.save('tx-expense', { amounts: [7, 7] }, 60), device.edit('UPDATE transactions SET exchange_rate = 2')),
        balances: ['mono-new:-10', 'mono-to:10'],
        rate: 1,
        kept: { balances: ['mono-new:-7', 'mono-to:7'], rate: 2 }
    }
] as const;

const IN_ORDER = [{}, { chunkSize: 1, order: 'upload' }] as const;
const uploads = [{ upload: 'here first' }, { upload: 'there first' }, { upload: 'there first, then a conflict' }] as const;
const uploadedAndDelivered = uploads.flatMap(({ upload }) => ORDERS.map(delivery => ({ upload, delivery })));

const strictly = (start: ReturnType<typeof startWith>) =>
    Effect.tap(start, ({ cloud }) =>
        Effect.sync(() => {
            cloud.isStrict = true;
        })
    );

const upload = (
    { phone, tablet }: Devices,
    order: (typeof uploads)[number]['upload'],
    delivery: FakeCloudDeliveryOptionsInterface = {}
): Effect.Effect<unknown, unknown, Db> => {
    const pull = phone.pull(delivery);
    const steps = {
        'here first': [phone.push, tablet.pull(), tablet.push, pull],
        'there first': [tablet.push, pull, phone.push],
        'there first, then a conflict': [tablet.push, phone.push, pull]
    };

    return Effect.all(steps[order], { discard: true });
};

const replaceAccount = ({ tablet }: Devices) => Effect.andThen(tablet.reissue('mono-from', 'mono-new'), tablet.deleteAccount('mono-from'));

const expectOnAll = ({ phone, tablet, cloud, exchanged }: Devices, balances: readonly string[]) =>
    Effect.gen(function* () {
        const laptop = openDevice(yield* Effect.promise(() => buildTestDb()), tablet.database, cloud, 'device-c');

        yield* exchanged();
        yield* laptop.pull();

        for (const device of [phone, tablet, laptop]) {
            expect(yield* device.column<string>(NAMED_BALANCES)).toEqual(balances);
            yield* device.expectState({ pending: 0, outbox: [], hollow: 0, entriesOfDeleted: 0 });
            yield* device.matchesLedger;
        }
    });

describe('cloud-sync/an account replaced and deleted elsewhere', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('unsent edits', it => {
        it.effect.each(shapes.flatMap(shape => uploadedAndDelivered.map(row => ({ ...shape, ...row }))))(
            'moves a transaction with $name edited here, uploads: $upload, $delivery',
            ({ start, edit, upload: order, delivery, kept, ...lost }) =>
                Effect.gen(function* () {
                    const devices = yield* strictly(start);
                    const isLost = order === 'here first' || (order === 'there first' && delivery === ORDERS[2]);
                    const { balances, rate } = isLost ? lost : (kept ?? lost);

                    yield* edit(devices.phone);
                    yield* replaceAccount(devices);
                    yield* upload(devices, order, delivery);
                    yield* expectOnAll(devices, balances);
                    expect(yield* devices.phone.column<number>('SELECT exchange_rate AS value FROM transactions')).toEqual([rate]);
                })
        );

        it.effect.each([{}, { chunkSize: 1 }])('keeps a comment written with the lost split: %j', delivery =>
            Effect.gen(function* () {
                const devices = yield* strictly(startExpense);

                yield* split(devices.phone);
                yield* devices.phone.comment('tx-expense');
                yield* replaceAccount(devices);
                yield* upload(devices, 'there first', delivery);
                yield* expectOnAll(devices, ['mono-new:-10']);
                yield* devices.tablet.expectCount(`transactions WHERE comment = 'lunch'`, 1);
            })
        );

        it.effect.each(
            uploadedAndDelivered.flatMap(row => [
                { ...row, merged: 'before' },
                ...(row.upload === 'there first, then a conflict' ? [] : [{ ...row, merged: 'after' }])
            ])
        )('moves a split inside a merge made $merged the last sync, uploads: $upload, $delivery', ({ merged, upload: order, delivery }) =>
            Effect.gen(function* () {
                const devices = yield* strictly(startPair);
                const { phone, exchange } = devices;

                yield* phone.consolidate;
                yield* merged === 'before' ? exchange : Effect.void;
                yield* split(phone);
                yield* phone.edit(
                    `UPDATE transaction_entries SET original_transaction_id = transaction_id,
                        transaction_id = (SELECT id FROM transactions WHERE consolidation_type IS NOT NULL) WHERE sync_id LIKE 'split-%'`
                );
                yield* replaceAccount(devices);
                yield* upload(devices, order, delivery);
                yield* expectOnAll(devices, ['mono-new:-10', 'mono-to:10']);
                yield* merged === 'before' && order === 'there first' && IN_ORDER.some(each => Equal.equals(each, delivery))
                    ? phone.expectState({ merges: ['TRANSFER_PAIR'] })
                    : Effect.void;
            })
        );

        it.effect.each(
            ['mono-from', 'mono-to'].flatMap(refundTo =>
                [...new Set(['mono-from', refundTo])].flatMap(replaced =>
                    IN_ORDER.flatMap(delivery => uploads.slice(1).map(({ upload: order }) => ({ refundTo, replaced, delivery, order })))
                )
            )
        )('keeps an uploaded refund whose amount was split here: %j', ({ refundTo, replaced, delivery, order }) =>
            Effect.gen(function* () {
                const devices = yield* strictly(startWith(device => [device.openAccount('mono-new'), seedRefund(device, refundTo)]));
                const { phone, tablet, exchange } = devices;

                yield* phone.mergeRefund();
                yield* exchange;
                yield* phone.run(
                    `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, original_transaction_id, amount, exchange_rate)
                    SELECT 'half', sync_zone, type, account_id, transaction_id, original_transaction_id, amount / 2, exchange_rate
                    FROM transaction_entries WHERE original_transaction_id IS NOT NULL`
                );
                yield* phone.edit(
                    `UPDATE transaction_entries SET amount = amount / 2 WHERE original_transaction_id IS NOT NULL AND sync_id <> 'half'`
                );
                yield* tablet.reissue(replaced, 'mono-new');
                yield* tablet.deleteAccount(replaced);
                yield* upload(devices, order, delivery);
                const expected = yield* tablet.column<string>(NAMED_BALANCES);

                yield* expectOnAll(devices, expected);
                yield* phone.expectState({ merges: ['REFUND'] });
            })
        );

        it.effect.each(uploads.slice(1).flatMap(({ upload: order }) => IN_ORDER.map(delivery => ({ order, delivery }))))(
            'keeps an unsent amount of the expense when only its refund was on the deleted account: %j',
            ({ order, delivery }) =>
                Effect.gen(function* () {
                    const devices = yield* strictly(startWith(device => [device.openAccount('mono-new'), seedRefund(device, 'mono-to')]));
                    const { phone, tablet } = devices;

                    yield* phone.save('rf-refund-0', { amounts: [7] }, 60);
                    yield* phone.mergeRefund();
                    yield* phone.save('rf-expense', { amounts: [40] }, 60);
                    yield* tablet.split('rf-refund-0', [6, 4]);
                    yield* tablet.reissue('mono-to', 'mono-new');
                    yield* tablet.deleteAccount('mono-to');
                    yield* upload(devices, order, delivery);
                    yield* expectOnAll(devices, ['mono-from:-40', 'mono-new:10']);
                })
        );

        it.effect.each(
            [
                { isMergedAgain: false, order: uploads[1].upload },
                { isMergedAgain: true, order: uploads[1].upload },
                { isMergedAgain: true, order: uploads[2].upload }
            ].flatMap(row => IN_ORDER.map(delivery => ({ ...row, delivery })))
        )('does not bring back a refund that was undone here or moved to another expense: %j', ({ isMergedAgain, order, delivery }) =>
            Effect.gen(function* () {
                const devices = yield* strictly(
                    startWith(device => [
                        device.openAccount('mono-new'),
                        seedRefund(device, 'mono-to'),
                        device.bank('tx-expense', { amount: 4 * AMOUNT, seconds: 1 })
                    ])
                );
                const { phone, tablet, exchange } = devices;

                yield* phone.mergeRefund();
                yield* exchange;
                yield* phone.undo;
                yield* phone.save('rf-refund-0', { amounts: [9] }, 60);
                yield* isMergedAgain
                    ? Effect.andThen(phone.forgetUndo, phone.mergeRefund('tx-expense', 'rf-refund-0'))
                    : tablet.split('rf-refund-0', [6, 4]);
                yield* phone.save('tx-expense', { amounts: [30] }, 90);
                yield* tablet.reissue('mono-to', 'mono-new');
                yield* tablet.deleteAccount('mono-to');
                yield* upload(devices, order, delivery);
                yield* expectOnAll(devices, ['mono-from:-80', 'mono-new:10']);
                yield* phone.expectState({ merges: [], links: [] });
            })
        );

        it.effect.each(
            ['mono-from', 'mono-to'].flatMap(replaced =>
                [
                    ['rf-refund-0', 'deleted', 'rf-expense'],
                    ['rf-expense', 'deleted', 'rf-refund-0'],
                    ['rf-refund-0', 'rf-expense', 'deleted']
                ].map(order => ({ replaced, order }))
            )
        )('keeps a refund that nobody edited when its parts arrive one by one: %j', ({ replaced, order }) =>
            Effect.gen(function* () {
                const devices = yield* strictly(startWith(device => [device.openAccount('mono-new'), seedRefund(device, 'mono-to')]));
                const { phone, tablet, exchange } = devices;

                yield* phone.mergeRefund();
                yield* exchange;
                const [deletedId] = yield* phone.column<string>(`SELECT sync_id AS value FROM accounts WHERE external_id = '${replaced}'`);

                yield* tablet.reissue(replaced, 'mono-new');
                yield* tablet.deleteAccount(replaced);
                yield* tablet.push;
                yield* Effect.forEach(order, label => phone.receive(label === 'deleted' ? deletedId : label));
                yield* phone.pullOnly();
                yield* expectOnAll(devices, replaced === 'mono-to' ? ['mono-from:-50', 'mono-new:10'] : ['mono-new:-50', 'mono-to:10']);
            })
        );

        it.effect.each(IN_ORDER)('keeps a split transaction deleted that was removed here as a duplicate: %j', delivery =>
            Effect.gen(function* () {
                const devices = yield* strictly(startExpense);
                const { phone } = devices;

                yield* split(phone);
                yield* phone.run('UPDATE transactions SET deleted_at = unixepoch()');
                yield* phone.edit('UPDATE transaction_entries SET deleted_at = unixepoch()');
                yield* replaceAccount(devices);
                yield* upload(devices, 'there first', delivery);
                yield* phone.expectState({ balances: [], pending: 0, outbox: [] });
                yield* phone.expectCount('transactions WHERE deleted_at IS NULL', 0);
            })
        );

        it.effect.each(uploads)('keeps the other side of an edited transfer when one account is deleted, uploads: $upload', row =>
            Effect.gen(function* () {
                const devices = yield* strictly(startTransfer);

                yield* devices.phone.save('tx-expense', { amounts: [7, 7] }, 60);
                yield* devices.tablet.deleteAccount('mono-from');
                yield* upload(devices, row.upload);
                yield* expectOnAll(devices, [row.upload === 'there first' ? 'mono-to:7' : 'mono-to:10']);
            })
        );

        it.effect.each(['move', 'transfer'] as const)('returns a transaction to its account after an unsent %s to a deleted one', edit =>
            Effect.gen(function* () {
                const devices = yield* strictly(startExpense);
                const { phone, tablet } = devices;
                const id = yield* phone.accountId('mono-new');

                yield* edit === 'move'
                    ? phone.move('tx-expense', 'mono-new')
                    : Effect.andThen(
                          phone.run(`UPDATE transactions SET type = 'TRANSFER', to_account_id = ?`, id),
                          phone.edit(
                              `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                              SELECT 'debit', sync_zone, 'DEBIT', ?, id, ${AMOUNT}, 1 FROM transactions`,
                              id
                          )
                      );
                yield* tablet.deleteAccount('mono-new');
                yield* upload(devices, 'there first');
                yield* expectOnAll(devices, ['mono-from:-10']);
                yield* phone.expectCount(`transactions WHERE type = 'EXPENSE'`, 1);
            })
        );

        it.effect.each(['move', 'none'] as const)('takes a newer version that waits for its account, unsent edit: %s', edit =>
            Effect.gen(function* () {
                const devices = yield* strictly(startExpense);
                const { phone, tablet, exchange } = devices;

                yield* edit === 'move'
                    ? phone.move('tx-expense', 'mono-new')
                    : Effect.andThen(phone.move('tx-expense', 'mono-new'), exchange);
                yield* tablet.openAccount('mono-last');
                yield* tablet.move('tx-expense', 'mono-last');
                yield* tablet.editAmount('tx-expense', 9 * PRECISION);
                yield* tablet.deleteAccount('mono-new');
                yield* tablet.push;
                yield* phone.receive('tx-expense');
                yield* phone.receive('mono-new');
                yield* phone.pullOnly('mono-last');
                yield* expectOnAll(devices, ['mono-last:-9']);
            })
        );

        it.effect('keeps a merged transaction after an unsent move to a deleted account', () =>
            Effect.gen(function* () {
                const devices = yield* strictly(startPair);
                const { phone, tablet, exchange } = devices;

                yield* phone.consolidate;
                yield* exchange;
                yield* phone.save('tx-expense', { account: 'mono-new' }, 60);
                yield* tablet.deleteAccount('mono-new');
                yield* upload(devices, 'there first');
                yield* expectOnAll(devices, ['mono-from:-10', 'mono-to:10']);
                yield* phone.expectCount('transactions WHERE external_id IS NOT NULL', 2);
            })
        );

        it.effect.each(uploads)('keeps a transaction deleted after an unsent move to a deleted account, uploads: $upload', row =>
            Effect.gen(function* () {
                const devices = yield* strictly(startExpense);
                const { phone, tablet } = devices;

                yield* phone.move('tx-expense', 'mono-new');
                yield* phone.remove('tx-expense');
                yield* tablet.deleteAccount('mono-new');
                yield* upload(devices, row.upload);
                yield* expectOnAll(devices, []);
            })
        );

        it.effect.each(uploads.slice(0, 2))('keeps a transaction deleted that was only on the deleted account, uploads: $upload', row =>
            Effect.gen(function* () {
                const devices = yield* strictly(startExpense);

                yield* split(devices.phone);
                yield* devices.tablet.deleteAccount('mono-from');
                yield* upload(devices, row.upload);
                yield* expectOnAll(devices, []);
                yield* devices.phone.expectCount('transactions', 0);
            })
        );
    });
});
