import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';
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

const firsts = ['phone', 'tablet'] as const;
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
                    yield* phone.push;
                    yield* tablet.push;
                    yield* exchanged();
                    yield* expectBalances(devices, ['mono-from:-10', 'mono-to:10']);
                })
        );

        it.effect('keeps waiting for an account that has not arrived yet', () =>
            Effect.gen(function* () {
                const devices = yield* strictly(
                    startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.bank('tx-income', { mcc: '4829', seconds: 5 })])
                );
                const { phone, tablet, exchanged } = devices;

                yield* phone.openAccount('mono-late');
                yield* phone.move('tx-expense', 'mono-late');
                yield* phone.push;
                yield* tablet.comment('tx-expense');
                yield* tablet.receive('tx-expense');
                yield* tablet.expectState({ pending: 1 });
                yield* tablet.pull();
                yield* exchanged();
                yield* expectBalances(devices, ['mono-late:-10', 'mono-to:10']);
                yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
            })
        );
    });
});
