import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';

const EXPENSE = 'tx-expense';
const PARTS = `SELECT (e.amount / 1000000) || ' ' || COALESCE(c.title, '-') AS value FROM transaction_entries e
    LEFT JOIN categories c ON c.id = e.category_id AND c.title = 'Custom' ORDER BY e.sync_id`;
const start = startWith(device => [device.bank(EXPENSE), device.seed.category('Custom'), device.split(EXPENSE, [5, 3, 2])]);
const setAmounts = (amounts: readonly number[]) =>
    `UPDATE transaction_entries SET amount = 1000000 * CASE substr(sync_id, -1) WHEN '0' THEN ${amounts[0]} WHEN '1' THEN ${amounts[1]} ELSE ${amounts[2]} END`;
const SET_CATEGORY = `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE title = 'Custom'), category_source = 'USER'
    WHERE sync_id LIKE '%-0'`;

const cases = [
    { name: 'two amount edits', leading: setAmounts([6, 2, 2]), trailing: setAmounts([4, 3, 3]), result: ['4 -', '3 -', '3 -'] },
    { name: 'a category, then amounts', leading: SET_CATEGORY, trailing: setAmounts([4, 4, 2]), result: ['4 Custom', '4 -', '2 -'] },
    { name: 'amounts, then a category', leading: setAmounts([4, 4, 2]), trailing: SET_CATEGORY, result: ['4 Custom', '4 -', '2 -'] },
    {
        name: 'the same amounts and one category',
        leading: `${setAmounts([4, 4, 2])}, category_source = 'USER', category_id = CASE substr(sync_id, -1)
            WHEN '0' THEN (SELECT id FROM categories WHERE title = 'Custom') ELSE category_id END`,
        trailing: setAmounts([4, 4, 2]),
        result: ['4 Custom', '4 -', '2 -']
    }
];

describe('cloud-sync/a split that two devices change offline', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('split', it => {
        it.effect.each(cases.flatMap(testCase => [true, false].map(isPhoneFirst => ({ ...testCase, isPhoneFirst }))))(
            'keeps its total after $name, phone first $isPhoneFirst',
            testCase =>
                Effect.gen(function* () {
                    const { phone, tablet, both, exchange, exchanged } = yield* start;
                    const [leading, trailing] = testCase.isPhoneFirst ? [phone, tablet] : [tablet, phone];

                    yield* exchange;
                    yield* leading.edit(testCase.leading);
                    yield* trailing.edit(testCase.trailing);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* exchanged();
                    yield* both(device => Effect.map(device.column(PARTS), values => void expect(values).toEqual(testCase.result)));
                })
        );
    });
});
