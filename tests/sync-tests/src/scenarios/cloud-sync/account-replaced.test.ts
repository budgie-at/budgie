import { buildTestDb, makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncApplyService, SyncOutboxRepository } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, PRECISION, TransactionConsolidationTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { onDevice } from '../../harness/cloud/apply-harness';
import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { openDevice, ORDERS, pair, PAIRED, REFUNDED, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT, editsOf, entriesOf } from '../../harness/cloud/merge-edits';
import { openRecord } from '../../harness/cloud/merge-records';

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
        kept: { balances: ['mono-new:-9'], rate: 1, amounts: [4 * PRECISION, 5 * PRECISION] }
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

        const all = [phone, tablet, laptop];

        for (const device of all) {
            expect(yield* device.column<string>(NAMED_BALANCES)).toEqual(balances);
            yield* device.expectState({ pending: 0, outbox: [], hollow: 0, entriesOfDeleted: 0 });
            yield* device.matchesLedger;
        }

        return all;
    });

const pairAmounts = {
    split: [4 * PRECISION, 6 * PRECISION],
    'single amount': [7 * PRECISION],
    'amount and remote category': [7 * PRECISION],
    'single category': [AMOUNT],
    'uploaded split amount': [4 * PRECISION, 5 * PRECISION]
};

const splitPair = (
    isUploaded: boolean,
    isNewAccount = false,
    kind = TransactionConsolidationTypeEnum.TRANSFER_PAIR,
    edit: keyof typeof pairAmounts = 'split'
) =>
    Effect.gen(function* () {
        const devices = yield* strictly(isNewAccount ? pair : startPair);
        const { phone, exchange } = devices;

        yield* phone.consolidate;

        if (kind !== TransactionConsolidationTypeEnum.TRANSFER_PAIR) {
            yield* phone.run('UPDATE transactions SET consolidation_type = ? WHERE consolidation_type IS NOT NULL', kind);
        }

        const isRecategorized = edit === 'amount and remote category';
        yield* edit === 'single category' || isRecategorized ? phone.seed.category('Custom') : Effect.void;
        yield* isUploaded ? exchange : Effect.void;

        if (edit === 'single amount' || isRecategorized) {
            yield* phone.editAmount('tx-expense', 7 * PRECISION);
        }
        if (edit === 'single category' || isRecategorized) {
            const editor = isRecategorized ? devices.tablet : phone;
            yield* editor.edit(
                `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE title = 'Custom'), category_source = 'USER'
                WHERE ${entriesOf('tx-expense')}`
            );
        } else if (edit !== 'single amount') {
            yield* split(phone);
            yield* phone.edit(
                `UPDATE transaction_entries SET original_transaction_id = transaction_id,
                    transaction_id = (SELECT id FROM transactions WHERE consolidation_type IS NOT NULL) WHERE sync_id LIKE 'split-%'`
            );

            if (edit === 'uploaded split amount') {
                yield* exchange;
                yield* devices.tablet.expectAmounts('tx-expense', pairAmounts.split);
                yield* phone.edit(
                    `UPDATE transaction_entries SET amount = ? WHERE ${entriesOf('tx-expense')} AND amount = ?`,
                    5 * PRECISION,
                    6 * PRECISION
                );
            }
        }

        yield* isNewAccount ? devices.tablet.openAccount('mono-new') : Effect.void;
        yield* replaceAccount(devices);

        return devices;
    });

const paired = (kind: TransactionConsolidationTypeEnum) => ({
    ...PAIRED,
    links: [`tx-expense > ${kind}`, `tx-income > ${kind}`],
    merges: [kind],
    hollow: 0
});

const expectPair = (
    devices: Devices,
    isSplitKept: boolean,
    kind = TransactionConsolidationTypeEnum.TRANSFER_PAIR,
    edit: keyof typeof pairAmounts = 'split'
) =>
    Effect.gen(function* () {
        const all = yield* expectOnAll(devices, ['mono-new:-10', 'mono-to:10']);

        if (isSplitKept) {
            for (const device of all) {
                yield* device.expectState(paired(kind));
                yield* device.expectCount(`accounts WHERE external_id = 'mono-from'`, 0);
                yield* device.expectAmounts('tx-expense', pairAmounts[edit]);
                yield* device.expectAmounts('tx-income', [AMOUNT]);
                yield* device.expectCount('transaction_entries WHERE deleted_at IS NULL AND original_transaction_id IS NULL', 2);

                if (edit === 'single category' || edit === 'amount and remote category') {
                    expect(yield* device.categories('tx-expense')).toEqual(['Custom USER']);
                }
            }
        }
    });

const splitRefund = (refundTo: string, replaced: string) =>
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

        return devices;
    });

const expectRefund = (devices: Devices, balances: readonly string[]) =>
    Effect.gen(function* () {
        const all = yield* expectOnAll(devices, balances);

        for (const device of all) {
            yield* device.expectState(REFUNDED);
            yield* device.expectAmounts('rf-expense', [5 * AMOUNT]);
            yield* device.expectAmounts('rf-refund-0', [AMOUNT / 2, AMOUNT / 2]);
        }
    });

const pendingIdsOf = (phone: Device) =>
    onDevice(
        phone.database,
        Effect.flatMap(SyncOutboxRepository, repository => repository.findPending(100, [PERSONAL_SYNC_ZONE]))
    ).pipe(Effect.map(rows => rows.map(row => row.syncId)));

describe('cloud-sync/an account replaced and deleted elsewhere', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('unsent edits', it => {
        it.effect.each(shapes.flatMap(shape => uploadedAndDelivered.map(row => ({ ...shape, ...row }))))(
            'moves a transaction with $name edited here, uploads: $upload, $delivery',
            ({ start, edit, upload: order, delivery, kept, ...lost }) =>
                Effect.gen(function* () {
                    const devices = yield* strictly(start);
                    const edited = kept ?? lost;
                    const isRateConflict = order === 'there first' && delivery === ORDERS[2] && edited.rate !== lost.rate;
                    const expected = order === 'here first' || isRateConflict ? lost : edited;

                    yield* edit(devices.phone);
                    yield* replaceAccount(devices);
                    yield* upload(devices, order, delivery);
                    const all = yield* expectOnAll(devices, expected.balances);

                    for (const device of all) {
                        expect(yield* device.column<number>('SELECT exchange_rate AS value FROM transactions')).toEqual([expected.rate]);

                        if ('amounts' in expected) {
                            yield* device.expectAmounts('tx-expense', expected.amounts);
                        }
                    }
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
                const devices = yield* splitPair(merged === 'before');

                yield* upload(devices, order, delivery);
                yield* expectPair(devices, merged === 'before' && order !== 'here first');
            })
        );

        it.effect('keeps an unedited pair through separate fetches of the pair, deletion and source', () =>
            Effect.gen(function* () {
                const devices = yield* strictly(startPair);
                const { phone, tablet, exchange } = devices;
                const [deletedId] = yield* phone.column<string>(`SELECT sync_id AS value FROM accounts WHERE external_id = 'mono-from'`);
                const balances = ['mono-new:-10', 'mono-to:10'];

                yield* phone.consolidate;
                yield* exchange;
                yield* replaceAccount(devices);
                yield* tablet.push;

                for (const label of ['TRANSFER_PAIR', deletedId, 'tx-expense']) {
                    yield* phone.receive(label);
                    yield* phone.finishPull(Effect.void);
                    expect(yield* phone.column<string>(NAMED_BALANCES)).toEqual(balances);
                    yield* phone.expectState(PAIRED);
                    yield* phone.matchesLedger;
                }

                yield* phone.pullOnly();
                const all = yield* expectOnAll(devices, balances);

                for (const device of all) {
                    yield* device.expectState(PAIRED);
                    yield* device.expectAmounts('tx-expense', [AMOUNT]);
                    yield* device.expectAmounts('tx-income', [AMOUNT]);
                }
            })
        );

        it.effect.each(['tx-expense', 'TRANSFER_PAIR'])('holds both saves while only %s waits for the replacement account', first =>
            Effect.gen(function* () {
                const devices = yield* splitPair(true, true);
                const { phone, tablet } = devices;
                const [deletedId] = yield* phone.column<string>(`SELECT sync_id AS value FROM accounts WHERE external_id = 'mono-from'`);
                const pendingIds = pendingIdsOf(phone);

                yield* tablet.push;
                yield* phone.pullOnly(first, deletedId);
                yield* phone.finishPull(Effect.void);
                yield* phone.expectCount(`sync_pending WHERE missing_record_type = 'accounts' AND missing_sync_id = 'mono-new'`, 1);
                yield* phone.expectCount(`sync_outbox WHERE record_type = 'Transaction' AND operation = 'SAVE'`, 2);
                yield* phone.openAccount('mono-independent');
                expect(yield* pendingIds).toEqual(['mono-independent']);

                yield* phone.receive(first === 'tx-expense' ? 'TRANSFER_PAIR' : 'tx-expense', 'mono-new');
                yield* phone.finishPull(Effect.void);
                expect(yield* pendingIds).toContain(yield* phone.syncIdOf('TRANSFER_PAIR'));
                yield* expectPair(devices, true);
            })
        );

        it.effect('keeps the split refund when deletion finishes before the expense arrives', () =>
            Effect.gen(function* () {
                const devices = yield* splitRefund('mono-to', 'mono-to');
                const { phone, tablet, cloud } = devices;
                const balances = ['mono-from:-50', 'mono-new:10'];

                yield* tablet.push;
                const [{ records, deletions }] = cloud.pull('device-a');
                const sourceId = yield* phone.syncIdOf('rf-refund-0');
                const source = records.filter(record => openRecord(record).recordName === sourceId);

                expect(source).toHaveLength(1);
                expect(deletions).toHaveLength(1);
                yield* onDevice(
                    phone.database,
                    Effect.flatMap(SyncApplyService, service => service.apply({ records: source, deletions }, true))
                );
                yield* phone.finishPull(Effect.void);
                expect(yield* phone.column<string>(NAMED_BALANCES)).toEqual(balances);
                yield* phone.expectState(REFUNDED);
                yield* phone.expectAmounts('rf-refund-0', [AMOUNT / 2, AMOUNT / 2]);
                yield* phone.expectCount(`accounts WHERE external_id = 'mono-to'`, 0);
                yield* phone.matchesLedger;
                yield* phone.receive('rf-expense');
                yield* expectRefund(devices, balances);
            })
        );

        it.effect('keeps the edited split when the moved pair and account deletion arrive before the source in separate fetches', () =>
            Effect.gen(function* () {
                const devices = yield* splitPair(true);
                const { phone, tablet } = devices;
                const [deletedId] = yield* phone.column<string>(`SELECT sync_id AS value FROM accounts WHERE external_id = 'mono-from'`);

                yield* tablet.push;
                yield* phone.receive('TRANSFER_PAIR');
                yield* phone.receive(deletedId);
                yield* phone.expectState(PAIRED);
                yield* phone.expectAmounts('tx-expense', [4 * PRECISION, 6 * PRECISION]);
                yield* phone.receive('tx-expense');
                yield* phone.pullOnly();
                yield* expectPair(devices, true);
            })
        );

        it.effect.each([
            { first: 'tx-expense' as const, last: 'TRANSFER_PAIR', finish: false },
            { first: 'tx-expense' as const, last: 'TRANSFER_PAIR', finish: true },
            { first: 'tx-expense' as const, last: 'TRANSFER_PAIR', finish: true, edit: 'single amount' as const },
            { first: 'tx-expense' as const, last: 'TRANSFER_PAIR', finish: true, edit: 'amount and remote category' as const },
            { first: 'tx-expense' as const, last: 'TRANSFER_PAIR', finish: true, edit: 'single category' as const },
            { first: 'tx-expense' as const, last: 'TRANSFER_PAIR', finish: true, edit: 'uploaded split amount' as const },
            { first: TransactionConsolidationTypeEnum.TRANSFER_PAIR, last: 'mono-new', finish: true },
            { first: TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER, last: 'mono-new', finish: true },
            { first: TransactionConsolidationTypeEnum.TRANSFER_PAIR, last: 'mono-new', finish: true, deleted: true }
        ])('keeps the edit when deletion arrives after $first and before $last: %j', ({ first, last, finish, deleted, edit }) =>
            Effect.gen(function* () {
                const isNewAccount = last === 'mono-new';
                const kind = first === 'tx-expense' ? TransactionConsolidationTypeEnum.TRANSFER_PAIR : first;
                const devices = yield* splitPair(true, isNewAccount, kind, edit);
                const { phone, tablet, cloud } = devices;

                yield* tablet.push;
                const [{ records, deletions }] = cloud.pull('device-a');
                const firstId = yield* phone.syncIdOf(first);
                const lastId = yield* phone.syncIdOf(last);
                const early = records.filter(record => openRecord(record).recordName === firstId);
                const late = records.filter(record => openRecord(record).recordName === lastId);
                const rest = records.filter(record => ![firstId, lastId].includes(openRecord(record).recordName));
                const apply = (page: typeof records, removed: typeof deletions = []) =>
                    onDevice(
                        phone.database,
                        Effect.flatMap(SyncApplyService, service => service.apply({ records: page, deletions: removed }, true))
                    );

                expect(early).toHaveLength(1);
                expect(late).toHaveLength(1);
                expect(deletions).toHaveLength(1);
                yield* apply(early);
                yield* apply(rest, deletions);
                yield* finish ? phone.finishPull(Effect.void) : phone.resume;
                yield* phone.expectCount(
                    `sync_pending WHERE record_type = 'Account' AND missing_record_type = 'Awaited'`,
                    isNewAccount || !finish ? 1 : 0
                );
                yield* phone.expectCount(
                    `sync_pending WHERE missing_record_type = 'accounts' AND missing_sync_id = 'mono-new'`,
                    isNewAccount ? 2 : 0
                );
                yield* phone.expectState(paired(kind));
                yield* phone.expectAmounts('tx-expense', pairAmounts[edit ?? 'split']);
                yield* phone.matchesLedger;

                if (finish && !isNewAccount) {
                    expect(yield* phone.column<string>(NAMED_BALANCES)).toEqual(['mono-new:-10', 'mono-to:10']);
                    yield* phone.expectCount(`accounts WHERE external_id = 'mono-from'`, 0);
                }

                if (deleted) {
                    yield* tablet.deleteAccount('mono-new');
                    yield* tablet.push;
                    const [next] = cloud.pull('device-a');
                    const removed = next.deletions.filter(({ recordName }) => recordName === lastId);
                    expect(removed).toHaveLength(1);
                    yield* apply([], removed);
                    yield* phone.finishPull(Effect.void);
                    yield* phone.expectState({ pending: 0, hollow: 0, entriesOfDeleted: 0, balances: [AMOUNT] });
                    yield* phone.expectCount(`accounts WHERE external_id = 'mono-from'`, 0);
                    yield* phone.expectCount(
                        `sync_record WHERE sync_zone = 'personal' AND sync_id = 'mono-new' AND record_type = 'Deleted'`,
                        1
                    );
                    yield* phone.matchesLedger;
                    yield* apply(
                        next.records,
                        next.deletions.filter(({ recordName }) => recordName !== lastId)
                    );
                    yield* phone.finishPull(Effect.void);
                    yield* expectOnAll(devices, ['mono-to:10']);

                    return;
                }

                const pendingIds = pendingIdsOf(phone);

                if (isNewAccount) {
                    yield* phone.openAccount('mono-independent');
                    expect(yield* pendingIds).toEqual(['mono-independent']);
                }

                if (edit === 'amount and remote category') {
                    expect(openRecord(early[0]).encryptedFields['externalId']).toBe('tx-expense');
                    expect(openRecord(late[0]).encryptedFields['externalId'] ?? null).toBeNull();
                    yield* phone.expectCount(
                        `sync_record WHERE sync_id = '${lastId}' AND json_extract(payload, '$.encryptedFields.externalId') IS NULL`,
                        1
                    );
                }

                yield* apply(late);
                yield* phone.finishPull(Effect.void);
                const mergeId = yield* phone.syncIdOf(kind);

                const pending = yield* pendingIds;
                yield* expectPair(devices, true, kind, edit);
                expect(pending).toContain(mergeId);
            })
        );

        it.effect.each(
            [
                { refundTo: 'mono-from', replaced: 'mono-from', balances: ['mono-new:-40'] },
                { refundTo: 'mono-to', replaced: 'mono-from', balances: ['mono-new:-50', 'mono-to:10'] },
                { refundTo: 'mono-to', replaced: 'mono-to', balances: ['mono-from:-50', 'mono-new:10'] }
            ].flatMap(row => ORDERS.flatMap(delivery => uploads.slice(1).map(({ upload: order }) => ({ ...row, delivery, order }))))
        )('keeps an uploaded refund whose amount was split here: %j', ({ refundTo, replaced, balances, delivery, order }) =>
            Effect.gen(function* () {
                const devices = yield* splitRefund(refundTo, replaced);

                yield* upload(devices, order, delivery);
                yield* expectRefund(devices, balances);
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
