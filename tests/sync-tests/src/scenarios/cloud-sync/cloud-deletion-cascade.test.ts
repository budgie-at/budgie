import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

const strictly = (start: ReturnType<typeof startWith>) =>
    Effect.tap(start, ({ cloud }) =>
        Effect.sync(() => {
            cloud.isStrict = true;
        })
    );

const pairRows = startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.bank('tx-income', { mcc: '4829', seconds: 5 })]);
const captureRows = startWith(device => [device.bank('tx-expense', { mcc: '4829' }), device.capture(60)]);

const merges = [
    { name: 'a transfer pair', start: pairRows, accounts: ['mono-from', 'mono-to'], balances: [-AMOUNT, AMOUNT] },
    { name: 'an absorbed capture', start: captureRows, accounts: ['mono-from'], balances: [-AMOUNT] }
] as const;

const archiveRows = merges.flatMap(merge =>
    merge.accounts.flatMap(account =>
        (['merging device', 'other device'] as const).flatMap(archiver =>
            [true, false].flatMap(isUploaded =>
                (['merging device', 'other device'] as const).flatMap(restorer =>
                    [1, undefined].map(chunkSize => ({ merge, account, archiver, isUploaded, restorer, chunkSize }))
                )
            )
        )
    )
);

const accountRows = ['mono-from', 'mono-to'].flatMap(account =>
    (['the merge is not uploaded', 'the merge is uploaded first', 'both know the merge'] as const).map(order => ({
        account,
        order,
        balances: account === 'mono-from' ? [AMOUNT] : [-AMOUNT]
    }))
);

const categoryRows = [false, true].flatMap(isMerged => (['the deletion', 'the assignment'] as const).map(first => ({ isMerged, first })));

describe('cloud-sync/cloud deletions that cascade', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('cascades', it => {
        it.effect.each(archiveRows)(
            '$merge.name: $account archived by the $archiver, uploaded $isUploaded, restored by the $restorer, chunk $chunkSize',
            row =>
                Effect.gen(function* () {
                    const { phone, tablet, exchange, exchanged } = yield* strictly(row.merge.start);
                    const devices = { 'merging device': phone, 'other device': tablet };
                    const delivery = row.chunkSize === undefined ? {} : { chunkSize: row.chunkSize };

                    yield* phone.consolidate;
                    yield* row.isUploaded ? Effect.andThen(phone.push, tablet.pull(delivery)) : Effect.void;
                    yield* devices[row.archiver].archive(row.account);
                    yield* devices[row.archiver].push;
                    yield* (row.archiver === 'merging device' ? tablet : phone).pull(delivery);
                    yield* exchange;
                    yield* devices[row.restorer].restore(row.account);
                    yield* exchange;
                    yield* devices[row.restorer].consolidate;
                    yield* exchanged({ balances: [...row.merge.balances] }, delivery);
                })
        );

        it.effect.each(accountRows)('$account deleted elsewhere while $order', row =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(pairRows);

                yield* phone.consolidate;
                yield* row.order === 'both know the merge' ? Effect.andThen(phone.push, tablet.pull()) : Effect.void;
                yield* tablet.deleteAccount(row.account);
                yield* row.order === 'the merge is uploaded first' ? phone.push : Effect.void;
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectBalances(row.balances);
                yield* phone.matchesLedger;
                yield* exchanged({ balances: row.balances, links: [], merges: [] });
            })
        );

        it.effect.each(['the expense', 'the deletion'])('an expense added on an account deleted elsewhere, %s uploads first', first =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(startWith(() => []));

                yield* phone.bank('tx-expense', { mcc: '4829' });
                yield* tablet.deleteAccount('mono-from');
                const [leading, trailing] = first === 'the expense' ? [phone, tablet] : [tablet, phone];

                yield* leading.push;
                yield* trailing.pull();
                yield* exchanged({ balances: [] });
            })
        );

        it.effect.each(categoryRows)('a category deleted elsewhere while assigned (merged $isMerged), $first uploads first', row =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* strictly(
                    startWith(device => [
                        device.bank('tx-expense', { mcc: '4829' }),
                        device.bank('tx-income', { mcc: '4829', seconds: 5 }),
                        device.seed.category('Custom')
                    ])
                );

                yield* row.isMerged ? phone.consolidate : Effect.void;
                yield* phone.edit(
                    `UPDATE transaction_entries SET category_source = 'USER',
                        category_id = (SELECT id FROM categories WHERE title = 'Custom')
                    WHERE COALESCE(original_transaction_id, transaction_id) = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`
                );
                yield* tablet.deleteCategory('Custom');
                const [first, second] = row.first === 'the deletion' ? [tablet, phone] : [phone, tablet];

                yield* first.push;
                yield* second.pull();
                yield* exchanged({ balances: [-AMOUNT, AMOUNT] });
            })
        );
    });
});
