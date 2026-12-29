import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import type { OwnDevice } from './own-devices';

const RECEIPTS =
    'SELECT t.external_id AS value FROM transaction_receipts r INNER JOIN transactions t ON t.id = r.transaction_id ORDER BY 1';
export const MOVE_RECEIPT = `UPDATE transaction_receipts SET transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-other')`;

export const ADD_CATEGORY = `INSERT INTO categories (title, icon, sync_id, sync_zone) SELECT 'mine', icon, 'mine', 'personal' FROM categories LIMIT 1`;
export const PICK_CATEGORY = `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'mine'), category_source = 'USER'
    WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`;
export const addReceipt = (externalId: string) =>
    `INSERT INTO transaction_receipts (transaction_id, fingerprint, sync_id, sync_zone)
    SELECT id, 'same-receipt', 'receipt-' || external_id, 'personal' FROM transactions WHERE external_id = '${externalId}'`;

export const expectReceipts = Effect.fnUntraced(function* (devices: readonly OwnDevice[], externalIds: readonly string[]) {
    for (const device of devices) {
        expect(yield* device.column(RECEIPTS)).toEqual(externalIds);
    }
});

export const unseenBy = (sender: OwnDevice, receiver: OwnDevice) => sender.zone.changesSince(receiver.seen.own).records;

export const deliver = (device: OwnDevice, records: Parameters<OwnDevice['own']['receive']>[0]) =>
    device.provide(device.own.receive(records));

export const runUnsent = Effect.fnUntraced(function* (device: OwnDevice, statement: string) {
    yield* device.run(statement);
    yield* device.run(`DELETE FROM sync_outbox WHERE record_type IN ('Category', 'Tag')`);
});

export const syncIdOf = (device: OwnDevice, externalId: string) =>
    Effect.map(
        device.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = '${externalId}'`),
        ([syncId]) => syncId
    );

export const publishBeforeAccount = Effect.fnUntraced(function* <A, E, R>(device: OwnDevice, change: Effect.Effect<A, E, R>) {
    yield* device.publish();
    yield* change;
    yield* device.publish();
    yield* device.edit(`UPDATE accounts SET title = 'Late' WHERE external_id = 'late'`);
    yield* device.publish();
});

export const bankIntoLateAccount = (device: OwnDevice) =>
    Effect.andThen(device.bank('tx-late', { seconds: 10 }), device.move('tx-late', 'late'));

export const rescanAfterDeletion = Effect.fnUntraced(function* <A, E, R>(device: OwnDevice, settle: Effect.Effect<A, E, R>) {
    yield* device.run(addReceipt('tx-expense'));
    yield* settle;
    yield* device.remove('tx-expense', 'hard');
    yield* device.bank('tx-again', { seconds: 20 });
    yield* device.run(addReceipt('tx-again'));
});

export const foldBothWays = Effect.fnUntraced(function* <A, E, R>(phone: OwnDevice, tablet: OwnDevice, settle: Effect.Effect<A, E, R>) {
    yield* phone.bank('tx-expense-2', { seconds: 9 });
    yield* settle;
    yield* phone.absorb('tx-expense', 'tx-expense-2', 'MANUAL_EXPENSE_DUPLICATE');
    yield* tablet.absorb('tx-expense-2', 'tx-expense', 'MANUAL_EXPENSE_DUPLICATE');
    yield* settle;
});

export const expectNeverPublished = Effect.fnUntraced(function* <A, E, R>(
    published: () => string,
    settle: Effect.Effect<A, E, R>,
    text: string
) {
    yield* settle;
    expect(published()).not.toContain(text);
});

export const splitByPayment = Effect.fnUntraced(function* (sender: OwnDevice, receiver: OwnDevice, externalId: string) {
    const changed = unseenBy(sender, receiver);
    const paymentSyncId = yield* syncIdOf(sender, externalId);

    return {
        payment: changed.filter(({ syncId }) => syncId === paymentSyncId),
        others: changed.filter(({ syncId }) => syncId !== paymentSyncId)
    };
});

export const splitByAccount = (sender: OwnDevice, receiver: OwnDevice) => {
    const changed = unseenBy(sender, receiver);

    return {
        accounts: changed.filter(({ recordType }) => recordType === 'Account'),
        others: changed.filter(({ recordType }) => recordType !== 'Account')
    };
};

export const expectReceiptsAfterSettling = Effect.fnUntraced(function* <A, E, R>(
    phone: OwnDevice,
    tablet: OwnDevice,
    settle: Effect.Effect<A, E, R>,
    externalIds: readonly string[]
) {
    yield* expectReceipts([tablet], externalIds);
    yield* settle;
    yield* expectReceipts([phone, tablet], externalIds);
});
