import { AccountRepository, TransactionReceiptRepository } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { openOwnFamily } from '../../harness/cloud/own-devices';
import {
    ADD_CATEGORY,
    MOVE_RECEIPT,
    PICK_CATEGORY,
    addReceipt,
    deliver,
    expectReceipts,
    expectReceiptsAfterSettling,
    rescanAfterDeletion,
    runUnsent,
    splitByAccount,
    splitByPayment,
    syncIdOf,
    unseenBy
} from '../../harness/cloud/own-steps';

it.effect('a receipt scanned again after its payment was deleted does not block the other phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* rescanAfterDeletion(phone, settle);
        yield* settle;
        yield* expectReceipts([tablet], ['tx-again']);
        yield* tablet.bank('tx-tablet', { seconds: 30 });
        yield* phone.bank('tx-phone', { seconds: 40 });
        yield* phone.run('DELETE FROM transaction_receipts');
        yield* tablet.run('DELETE FROM transaction_receipts');
        yield* phone.run(addReceipt('tx-phone'));
        yield* tablet.run(addReceipt('tx-tablet'));
        yield* settle;
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a receipt scanned again arrives even when the deletion of its old payment comes later', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* rescanAfterDeletion(phone, settle);
        yield* phone.publish();

        const records = unseenBy(phone, tablet);
        const isNew = ({ doc }: (typeof records)[number]) => JSON.stringify(doc).includes('tx-again');

        yield* deliver(tablet, records.filter(isNew));
        yield* deliver(
            tablet,
            records.filter(record => !isNew(record))
        );
        yield* expectReceipts([tablet], ['tx-again']);
    })
);

it.effect('a receipt that goes back to an earlier payment stays there when only that payment has arrived', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const moveReceipt = (externalId: string) =>
            `UPDATE transaction_receipts SET transaction_id = (SELECT id FROM transactions WHERE external_id = '${externalId}')`;

        yield* phone.bank('tx-bank', { seconds: 20 });
        yield* phone.absorb('tx-bank', 'tx-expense', 'MANUAL_EXPENSE_DUPLICATE');
        yield* phone.run(addReceipt('tx-bank'));
        yield* settle;
        yield* phone.run(moveReceipt('tx-expense'));
        yield* phone.undo;
        yield* phone.publish();

        const changed = unseenBy(phone, tablet);
        const expense = yield* syncIdOf(phone, 'tx-expense');

        for (const isFirst of [true, false]) {
            yield* deliver(
                tablet,
                changed.filter(({ syncId }) => (syncId === expense) === isFirst)
            );
            yield* expectReceipts([tablet], ['tx-expense']);
        }

        yield* settle;
        yield* expectReceipts([phone], ['tx-expense']);
    })
);

it.effect('a payment that gave its receipt away does not take it back when it is edited before its own record arrives', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* runUnsent(phone, ADD_CATEGORY);
        yield* phone.edit(PICK_CATEGORY);
        yield* phone.run(addReceipt('tx-expense'));
        yield* phone.bank('tx-other', { seconds: 20 });
        yield* settle;
        yield* tablet.expectCount('sync_pending', 1);
        yield* phone.run(MOVE_RECEIPT);
        yield* phone.publish();

        const { payment, others } = yield* splitByPayment(phone, tablet, 'tx-other');

        yield* deliver(tablet, payment);
        yield* tablet.edit(`UPDATE transactions SET comment = 'note' WHERE external_id = 'tx-expense'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* expectReceipts([tablet], ['tx-other']);
        yield* deliver(tablet, others);
        yield* expectReceipts([tablet], ['tx-other']);
        yield* settle;
        yield* expectReceipts([phone], ['tx-other']);
    })
);

it.effect('a receipt that moves from a payment the user edited to one from the bank arrives in two parts', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(`UPDATE transactions SET updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* phone.run(addReceipt('tx-expense'));
        yield* phone.bank('tx-other', { seconds: 20 });
        yield* settle;
        yield* phone.run(MOVE_RECEIPT);
        yield* phone.publish();

        const { payment, others } = yield* splitByPayment(phone, tablet, 'tx-other');

        yield* deliver(tablet, payment);
        yield* deliver(tablet, others);
        yield* expectReceiptsAfterSettling(phone, tablet, settle, ['tx-other']);
    })
);

it.effect('a receipt scanned again while its payment was archived stays with the new payment after a restore', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('second');
        yield* phone.run(addReceipt('tx-expense'));
        yield* phone.bank('tx-other', { seconds: 20 });
        yield* phone.move('tx-other', 'second');
        yield* settle;
        yield* phone.archive('mono-from');
        yield* settle;
        yield* expectReceipts([phone], []);
        yield* phone.run(addReceipt('tx-other'));
        yield* settle;
        yield* phone.restore('mono-from');
        yield* settle;
        yield* phone.edit(`UPDATE transactions SET comment = 'note', updated_by = 'user' WHERE external_id = 'tx-other'`);
        yield* settle;
        yield* expectReceipts([phone, tablet], ['tx-other']);
    })
);

it.effect('a payment that waits for its account does not take back a receipt that moved meanwhile', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(addReceipt('tx-expense'));
        yield* phone.bank('tx-other', { seconds: 20 });
        yield* settle;
        yield* phone.openAccount('late');
        yield* phone.move('tx-expense', 'late');
        yield* phone.publish();

        const { accounts, others } = splitByAccount(phone, tablet);

        yield* deliver(tablet, others);
        yield* tablet.expectCount('sync_pending', 1);
        yield* phone.run(MOVE_RECEIPT);
        yield* phone.publish();

        const other = yield* syncIdOf(phone, 'tx-other');
        const moved = phone.zone.changesSince(0).records.filter(({ syncId }) => syncId === other);

        yield* deliver(tablet, moved);
        yield* tablet.edit(`UPDATE transactions SET comment = 'note', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* tablet.provide(tablet.own.absorb());
        yield* deliver(tablet, accounts);
        yield* expectReceiptsAfterSettling(phone, tablet, settle, ['tx-other']);
    })
);

it.effect('a payment that waits for its account does not take back a receipt scanned on this phone meanwhile', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tablet.bank('tx-other', { seconds: 20 });
        yield* settle;
        yield* phone.openAccount('late');
        yield* phone.bank('tx-late', { seconds: 30 });
        yield* phone.move('tx-late', 'late');
        yield* phone.run(addReceipt('tx-late'));
        yield* phone.publish();

        const { accounts, others } = splitByAccount(phone, tablet);

        yield* deliver(tablet, others);
        yield* tablet.expectCount('sync_pending', 1);
        yield* tablet.run(addReceipt('tx-other'));
        yield* tablet.provide(tablet.own.absorb());
        yield* deliver(tablet, accounts);
        yield* expectReceiptsAfterSettling(phone, tablet, settle, ['tx-other']);
    })
);

for (const isMovedBack of [true, false]) {
    it.effect(`a receipt two phones moved apart is on the same payment everywhere after it is ${isMovedBack ? 'moved' : 'removed'}`, () =>
        Effect.gen(function* () {
            const { phone, tablet, settle } = yield* openOwnFamily;
            const receiptOf = (externalId: string) =>
                `UPDATE transaction_receipts SET transaction_id = (SELECT id FROM transactions WHERE external_id = '${externalId}')`;

            yield* phone.bank('tx-other', { seconds: 20 });
            yield* phone.bank('tx-third', { seconds: 30 });
            yield* phone.run(addReceipt('tx-expense'));
            yield* settle;
            yield* tablet.run(MOVE_RECEIPT);
            yield* tablet.provide(tablet.own.absorb());
            yield* phone.run(receiptOf('tx-third'));
            yield* settle;
            yield* expectReceipts([phone, tablet], ['tx-third']);
            yield* phone.run(isMovedBack ? MOVE_RECEIPT : 'DELETE FROM transaction_receipts');
            yield* settle;
            yield* expectReceipts([phone, tablet], ['tx-other']);
        })
    );
}

it.effect('the family does not see a receipt that belongs to a private payment now', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, hidden, settle } = yield* openOwnFamily;

        yield* phone.bank('tx-other', { seconds: 20 });
        yield* phone.bank('tx-third', { seconds: 30 });
        yield* phone.edit(`UPDATE transaction_entries SET account_id = (SELECT id FROM accounts WHERE sync_id = '${hidden}')
            WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-third')`);
        yield* phone.edit(
            `UPDATE transactions SET from_account_id = (SELECT id FROM accounts WHERE sync_id = '${hidden}') WHERE external_id = 'tx-third'`
        );
        yield* phone.run(addReceipt('tx-expense'));
        yield* settle;
        yield* tablet.run(MOVE_RECEIPT);
        yield* tablet.provide(tablet.own.absorb());
        yield* phone.run(`UPDATE transaction_receipts SET transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-third')`);
        yield* phone.share(shared);
        yield* settle;
        yield* expectReceipts([phone, tablet], ['tx-third']);
        yield* partner.expectCount(`transactions WHERE sync_zone = 'a'`, 2);
        yield* expectReceipts([partner], []);
        yield* phone.run('DELETE FROM transaction_receipts');
        yield* settle;
        yield* expectReceipts([phone, tablet], ['tx-other']);
        yield* partner.expectCount('transaction_receipts', 1);
    })
);

it.effect('a receipt and a bank number of the family do not count as mine', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.run(addReceipt('tx-expense'));
        yield* phone.share(shared);
        yield* settle;
        yield* partner.expectCount('transaction_receipts', 1);
        yield* partner.run(`INSERT INTO account_external_ids (account_id, external_id, sync_id, sync_zone)
            SELECT id, 'same-number', 'number', 'a' FROM accounts WHERE sync_zone = 'a'`);
        yield* partner.onServices(
            Effect.gen(function* () {
                expect(yield* (yield* TransactionReceiptRepository).findByFingerprint('same-receipt')).toBeUndefined();
                yield* (yield* AccountRepository).removeExternalIdAlias('same-number');
            }).pipe(Effect.provide([TransactionReceiptRepository.layer, AccountRepository.layer]))
        );
        yield* partner.expectCount(`account_external_ids WHERE external_id = 'same-number'`, 1);
    })
);
