import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { ORDERS, permute, refundsOf, runCase, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

import type { MergeCaseInterface } from '../../harness/cloud/merge-devices';

const INNER = '12222222-2222-5222-8222-222222222222';
const OUTER = '22222222-2222-5222-8222-222222222222';

const twoRefunds = refundsOf(50, [20, 30]);

const cases: readonly MergeCaseInterface[] = (['phone', 'tablet'] as const).flatMap(first => {
    const second = first === 'phone' ? 'tablet' : 'phone';

    return [
        {
            name: `keeps a second refund that the tablet adds while the phone undoes the first, ${first} pushing first`,
            start: twoRefunds.pipe(Effect.tap(({ phone, tablet }) => Effect.all([phone.mergeRefund(), phone.push, tablet.pull()]))),
            steps: (devices, delivery) => [
                devices.phone.undo,
                devices.tablet.mergeRefund('rf-expense', 'rf-refund-1'),
                devices[first].push,
                devices[second].pull(delivery),
                devices.exchanged({ links: ['rf-refund-1 > rf-expense'], merges: ['REFUND'] })
            ]
        },
        {
            name: `separates the refund that is left when the phone undoes two and the tablet deletes one, ${first} pushing first`,
            start: twoRefunds.pipe(
                Effect.tap(({ phone, tablet }) =>
                    Effect.all([phone.mergeRefund(), phone.mergeRefund('rf-expense', 'rf-refund-1'), phone.push, tablet.pull()])
                )
            ),
            steps: (devices, delivery) => [
                devices.phone.undo,
                devices.tablet.remove('rf-refund-1'),
                devices[first].push,
                devices[second].pull(delivery),
                devices.exchanged({
                    balances: [-90 * AMOUNT],
                    links: [],
                    merges: [],
                    entriesOfDeleted: first === 'phone' && 'order' in delivery && delivery.order === 'reverse' ? 1 : 0
                })
            ]
        }
    ] satisfies readonly MergeCaseInterface[];
});

describe('cloud-sync/several sources of one merge', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('sources', it => {
        for (const testCase of cases) {
            it.effect.each(ORDERS)(`${testCase.name} %o`, delivery => runCase(testCase, delivery));
        }

        it.effect.each(permute([0, 1, 2, 3, 4]).map(order => ({ order })))(
            'gives a fresh device a nested merge from its five records in the order $order',
            ({ order }) =>
                Effect.gen(function* () {
                    const { phone, tablet } = yield* startWith(device => [
                        device.bank('tx-expense'),
                        device.bank('tx-income'),
                        device.bank('income-2')
                    ]);

                    yield* phone.insertMerge(INNER, 'tx-expense', 'tx-income');
                    yield* phone.run(`UPDATE transactions SET external_id = 'inner' WHERE sync_id = ?`, INNER);
                    yield* phone.insertMerge(OUTER, 'inner', 'income-2');
                    yield* phone.push;

                    const records = yield* phone.records(INNER, OUTER, 'tx-expense', 'tx-income', 'income-2');

                    yield* tablet.startWithoutTransactions;
                    yield* Effect.forEach(order, index => tablet.deliver(records[index]));
                    yield* tablet.matchesLedger;
                    expect(yield* tablet.state).toEqual(yield* phone.state);
                })
        );
    });
});
