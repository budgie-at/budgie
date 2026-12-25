import { makeTestDbLayer } from '@budgie-at/test-kit';
import { PRECISION } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';

const rows = (['the amount edit', 'the category'] as const).flatMap(first =>
    [
        { name: 'one entry', amounts: [77], categories: ['Custom'] },
        { name: 'two entries', amounts: [40, 37], categories: [null, null] }
    ].map(edit => ({ ...edit, first }))
);

describe('cloud-sync/a new amount against a new category', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('entries', it => {
        it.effect.each(rows)('$name, $first uploads first', ({ first, amounts, categories }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged, cloud } = yield* startWith(device => [
                    device.bank('tx-expense', { mcc: '4829' }),
                    device.seed.category('Custom')
                ]);

                cloud.isStrict = true;

                yield* phone.split('tx-expense', amounts);
                yield* tablet.edit(
                    `UPDATE transaction_entries SET category_source = 'USER',
                        category_id = (SELECT id FROM categories WHERE title = 'Custom')
                    WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`
                );
                const [leading, trailing] = first === 'the amount edit' ? [phone, tablet] : [tablet, phone];

                yield* leading.push;
                yield* trailing.pull();
                yield* exchanged();
                yield* phone.expectAmounts(
                    'tx-expense',
                    [...amounts].sort((left, right) => left - right).map(amount => amount * PRECISION)
                );

                const titles = yield* phone.column<string | null>(
                    `SELECT c.title AS value FROM transaction_entries e LEFT JOIN categories c ON c.id = e.category_id
                    WHERE e.deleted_at IS NULL ORDER BY e.amount`
                );

                expect(amounts.length === 1 ? titles : titles.length).toEqual(amounts.length === 1 ? categories : categories.length);
            })
        );

        it.effect('keeps the category the user chose over a rule category when the other device also changed the amount', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* startWith(device => [
                    device.bank('tx-expense', { mcc: '4829' }),
                    device.seed.category('Custom'),
                    device.seed.category('Ruled')
                ]);
                const categorise = (title: string, source: string) => `UPDATE transaction_entries SET category_source = '${source}',
                    category_id = (SELECT id FROM categories WHERE title = '${title}')
                    WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`;

                yield* phone.edit(categorise('Ruled', 'RULE'));
                yield* tablet.edit(categorise('Custom', 'USER'));
                yield* tablet.editAmount('tx-expense', 77 * PRECISION);
                yield* tablet.push;
                yield* phone.pull();
                yield* exchanged();
                yield* phone.expectAmounts('tx-expense', [77 * PRECISION]);
                expect(
                    yield* phone.column<string>(
                        `SELECT c.title AS value FROM transaction_entries e INNER JOIN categories c ON c.id = e.category_id`
                    )
                ).toEqual(['Custom']);
            })
        );

        it.effect.each(['the amount', 'the category'])(
            'keeps the source of a rule category next to an amount changed in place, %s first',
            first =>
                Effect.gen(function* () {
                    const { phone, tablet, exchanged } = yield* startWith(device => [
                        device.bank('tx-expense'),
                        device.seed.category('Ruled')
                    ]);
                    const [leading, trailing] = first === 'the amount' ? [phone, tablet] : [tablet, phone];

                    yield* phone.edit(`UPDATE transaction_entries SET amount = ${77 * PRECISION}, updated_at = updated_at + 60`);
                    yield* tablet.edit(
                        `UPDATE transaction_entries SET category_source = 'RULE', updated_at = updated_at + 120,
                        category_id = (SELECT id FROM categories WHERE title = 'Ruled')`
                    );
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* exchanged();
                    yield* phone.expectAmounts('tx-expense', [77 * PRECISION]);
                    expect(yield* phone.categories('tx-expense')).toEqual(['Ruled RULE']);
                })
        );
    });
});
