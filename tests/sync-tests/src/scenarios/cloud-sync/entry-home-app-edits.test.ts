import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT, entriesOf } from '../../harness/cloud/merge-edits';

import type { Db } from '@budgie/contracts';

type Devices = Effect.Success<ReturnType<typeof startWith>>;
type Device = Devices['phone'];

interface ShapeInterface {
    readonly start: ReturnType<typeof startWith>;
    readonly merge: (device: Device) => Effect.Effect<void, unknown, Db>;
    readonly edited: string;
    readonly original: number;
    readonly amount: number;
    readonly separate: readonly number[];
    readonly merged: readonly number[];
}

const shapes: Readonly<Record<string, ShapeInterface>> = {
    transfer: {
        start: startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.bank('tx-income', { mcc: '4829', seconds: 5 })]),
        merge: device => device.consolidate,
        edited: 'tx-expense',
        original: AMOUNT,
        amount: 6,
        separate: [-6_000_000, AMOUNT],
        merged: [-AMOUNT, AMOUNT]
    },
    refund: {
        start: startWith(device => [
            Effect.flatMap(device.accountId(), accountId =>
                device.seed.refundedExpense({ accountId, expenseAmount: AMOUNT, refundAmounts: [4_000_000], title: 'StoreX' })
            )
        ]),
        merge: device => device.mergeRefund(),
        edited: 'rf-refund-0',
        original: 4_000_000,
        amount: 3,
        separate: [-7_000_000],
        merged: [-7_000_000]
    }
};
const mergeShapes: Readonly<Record<string, ShapeInterface>> = {
    ...shapes,
    capture: {
        start: startWith(device => [device.bank('bank-0'), device.capture(60)]),
        merge: device => device.merge,
        edited: 'bank-0',
        original: AMOUNT,
        amount: 6,
        separate: [-16_000_000],
        merged: [-6_000_000]
    }
};
const ADD_FEE = `INSERT INTO transaction_entries
    (sync_id, sync_zone, type, account_id, transaction_id, original_transaction_id, amount, exchange_rate)
    SELECT 'added-fee', sync_zone, 'FEE', account_id, transaction_id, original_transaction_id, 1000000, 1 FROM transaction_entries WHERE `;
const parts = {
    category: `category_id = (SELECT id FROM categories WHERE title = 'Custom')`,
    bankCategory: 'mcc_category_id = (SELECT MAX(id) FROM mcc_categories)',
    account: `account_id = (SELECT id FROM accounts WHERE external_id = 'mono-new')`
} as const;
const partRows = Object.keys(mergeShapes).flatMap(shape =>
    (['category', 'bankCategory', 'account'] as const).flatMap(part =>
        [true, false].flatMap(isShared =>
            [true, false].flatMap(isAmountFirst =>
                (['upload', 'reverse'] as const).map(order => ({ shape, part, isShared, isAmountFirst, order }))
            )
        )
    )
);
const rows = Object.keys(shapes).flatMap(shape =>
    [1, 2, 3, 10].flatMap(chunkSize => (['upload', 'reverse', 'shuffled'] as const).map(order => ({ shape, chunkSize, order })))
);
const shortRows = rows.filter(({ chunkSize }) => chunkSize === 1 || chunkSize === 10);

describe('cloud-sync/an entry replaced by the editor', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('edits', it => {
        it.effect.each(rows.flatMap(row => [false, true].map(isSeparated => ({ ...row, isSeparated }))))(
            'counts once when the other device merged the old version: %j',
            ({ shape, isSeparated, ...delivery }) =>
                Effect.gen(function* () {
                    const { start, merge, edited, amount, separate, merged } = shapes[shape];
                    const { phone, tablet, exchanged } = yield* start;

                    yield* merge(tablet);
                    yield* tablet.push;
                    yield* phone.save(edited, { amounts: [amount] }, 60);
                    yield* phone.pull(delivery);
                    yield* isSeparated ? phone.undo : Effect.void;
                    yield* exchanged({ balances: [...(isSeparated ? separate : merged)] });
                    yield* phone.expectAmounts(edited, [amount * 1_000_000]);
                })
        );

        it.effect.each(rows)('counts once when both devices separated the merge: %j', ({ shape, ...delivery }) =>
            Effect.gen(function* () {
                const { start, merge, edited, amount, separate } = shapes[shape];
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* merge(phone);
                yield* exchange;
                yield* both(device => device.undo);
                yield* phone.save(edited, { amounts: [amount] }, 60);
                yield* phone.push;
                yield* tablet.pull(delivery);
                yield* exchanged({ balances: [...separate] });
                yield* phone.expectAmounts(edited, [amount * 1_000_000]);
            })
        );

        it.effect.each(rows)('keeps an entry added here while the other device edits after both separated: %j', ({ shape, ...delivery }) =>
            Effect.gen(function* () {
                const { start, merge, edited, amount } = shapes[shape];
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* merge(phone);
                yield* exchange;
                yield* both(device => device.undo);
                yield* tablet.split(edited, [2, 1]);
                yield* phone.save(edited, { amounts: [amount] }, 60);
                yield* phone.push;
                yield* tablet.pull(delivery);
                yield* tablet.expectAmounts(edited, [1_000_000, 2_000_000]);
                yield* exchanged();
            })
        );

        it.effect.each(partRows)(
            'keeps an amount and another part changed in a merge: %j',
            ({ shape, part, isShared, isAmountFirst, order }) =>
                Effect.gen(function* () {
                    const { start, merge, edited, amount, merged } = mergeShapes[shape];
                    const { phone, tablet, exchange, exchanged } = yield* start;

                    yield* phone.openAccount('mono-new');
                    yield* phone.seed.category('Custom');
                    yield* exchange;
                    yield* merge(tablet);
                    yield* isShared ? exchange : Effect.void;
                    yield* isShared ? phone.editAmount(edited, amount * 1_000_000) : phone.save(edited, { amounts: [amount] }, 60);
                    yield* part === 'account'
                        ? tablet.reissue('mono-from', 'mono-new')
                        : tablet.edit(`UPDATE transaction_entries SET ${parts[part]} WHERE ${entriesOf(edited)}`);

                    const [first, second] = isAmountFirst ? [phone, tablet] : [tablet, phone];

                    yield* first.push;
                    yield* second.pull({ chunkSize: 1, order });
                    yield* exchanged({ balances: [...merged] });
                    yield* phone.expectAmounts(edited, [amount * 1_000_000]);
                    expect(
                        yield* phone.column(`SELECT ${parts[part]} AS value FROM transaction_entries WHERE ${entriesOf(edited)}`)
                    ).toEqual([1]);
                })
        );

        it.effect.each(
            shortRows.filter(({ shape }) => shape === 'refund').flatMap(row => [true, false].map(isMerged => ({ ...row, isMerged })))
        )('counts one of two amounts, the one uploaded last: %j', ({ isMerged, chunkSize, order }) =>
            Effect.gen(function* () {
                const { start, merge, edited } = shapes['refund'];
                const { phone, tablet, exchanged } = yield* start;

                yield* phone.save(edited, { amounts: [3] }, 60);
                yield* isMerged
                    ? Effect.andThen(merge(tablet), tablet.editAmount(edited, 3_500_000))
                    : tablet.save(edited, { amounts: [3.5] }, 60);
                yield* phone.push;
                yield* tablet.pull({ chunkSize, order });
                yield* exchanged({ balances: [isMerged ? -6_500_000 : 3_500_000 - AMOUNT] });
                yield* phone.expectAmounts(edited, [3_500_000]);
            })
        );

        it.effect.each(
            shortRows.flatMap(row =>
                [true, false].flatMap(isUndoFirst => [true, false].map(isFeeAdded => ({ ...row, isUndoFirst, isFeeAdded })))
            )
        )(
            'keeps the entries, a comment and an added fee when the other device undoes the merge: %j',
            ({ shape, isUndoFirst, isFeeAdded, ...delivery }) =>
                Effect.gen(function* () {
                    const { start, merge, edited, original } = shapes[shape];
                    const { phone, tablet, exchange, exchanged } = yield* start;

                    yield* merge(phone);
                    yield* exchange;
                    yield* phone.undo;
                    yield* tablet.comment(edited);
                    yield* isFeeAdded ? tablet.edit(ADD_FEE + entriesOf(edited)) : Effect.void;

                    const [first, second] = isUndoFirst ? [phone, tablet] : [tablet, phone];

                    yield* first.push;
                    yield* second.pull(delivery);
                    yield* exchanged({ merges: [] });
                    yield* phone.expectAmounts(edited, isFeeAdded ? [1_000_000, original] : [original]);
                    yield* phone.expectCount(`transactions WHERE external_id = '${edited}' AND comment = 'lunch'`, 1);
                })
        );

        it.effect.each(
            shortRows.flatMap(row =>
                [true, false].flatMap(isSaved => ['', `, category_source = 'USER'`].map(source => ({ ...row, isSaved, source })))
            )
        )(
            'keeps a category chosen in a merge when the other device undoes it and edits the amount: %j',
            ({ shape, isSaved, source, ...delivery }) =>
                Effect.gen(function* () {
                    const { start, merge, edited, amount } = shapes[shape];
                    const { phone, tablet, exchange, exchanged } = yield* start;

                    yield* phone.seed.category('Custom');
                    yield* exchange;
                    yield* merge(phone);
                    yield* exchange;
                    yield* phone.edit(`UPDATE transaction_entries SET ${parts.category}${source} WHERE ${entriesOf(edited)}`);
                    yield* tablet.undo;
                    yield* isSaved ? tablet.save(edited, { amounts: [amount] }, 60) : tablet.editAmount(edited, amount * 1_000_000);
                    yield* tablet.push;
                    yield* phone.pull(delivery);
                    yield* exchanged({ merges: [] });
                    yield* phone.expectAmounts(edited, [amount * 1_000_000]);
                    yield* phone.expectCount(`transaction_entries WHERE ${entriesOf(edited)} AND ${parts.category}`, 1);
                })
        );
    });
});
