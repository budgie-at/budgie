import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

import type { Db } from '@budgie/contracts';

type Devices = Effect.Success<ReturnType<typeof startWith>>;
type Device = Devices['phone'];

interface ShapeInterface {
    readonly start: ReturnType<typeof startWith>;
    readonly merge: (device: Device) => Effect.Effect<void, unknown, Db>;
    readonly edited: string;
    readonly amount: number;
    readonly separate: readonly number[];
    readonly merged: readonly number[];
}

const shapes: Readonly<Record<string, ShapeInterface>> = {
    transfer: {
        start: startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.bank('tx-income', { mcc: '4829', seconds: 5 })]),
        merge: device => device.consolidate,
        edited: 'tx-expense',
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
        amount: 3,
        separate: [-7_000_000],
        merged: [-7_000_000]
    }
};
const rows = Object.keys(shapes).flatMap(shape =>
    [1, 2, 3, 10].flatMap(chunkSize => (['upload', 'reverse', 'shuffled'] as const).map(order => ({ shape, chunkSize, order })))
);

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
    });
});
