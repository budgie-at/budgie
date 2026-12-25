import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    mergedOnBoth,
    ORDERS,
    pair,
    PAIRED,
    pairMergedOnTablet,
    refund,
    REFUNDED,
    refundMerged,
    runCase,
    SEPARATE,
    separate
} from '../../harness/cloud/merge-devices';
import { AMOUNT, byExternalId, EDITED_AMOUNT, entriesOf } from '../../harness/cloud/merge-edits';
import { editFirstEntry, editRecord, entriesIn } from '../../harness/cloud/merge-records';

import type { MergeCaseInterface } from '../../harness/cloud/merge-devices';

type Device = Effect.Success<typeof pair>['phone'];

const SPLIT = [4_000_000, 6_000_000];

const settled = (start: MergeCaseInterface['start']) => start.pipe(Effect.tap(({ settle }) => settle));

const editRevision = (device: Device, label: string) =>
    Effect.flatMap(device.syncIdOf(label), syncId =>
        device.column<number>(`SELECT sync_revision AS value FROM sync_outbox WHERE sync_id = '${syncId}'`)
    ).pipe(Effect.map(([revision]) => revision));

const categoriesOf = (device: Device) =>
    device.column<string | null>(
        `SELECT c.sync_id AS value FROM transaction_entries e LEFT JOIN categories c ON c.id = e.category_id
        WHERE COALESCE(e.original_transaction_id, e.transaction_id) = ${byExternalId('tx-expense')}`
    );

const chooseCategory = (device: Device) =>
    device
        .run(
            `UPDATE transaction_entries SET category_source = 'USER', category_id = (SELECT id FROM categories ORDER BY sync_id LIMIT 1)
            WHERE ${entriesOf('tx-expense')}`
        )
        .pipe(Effect.andThen(categoriesOf(device)));

const cases: readonly MergeCaseInterface[] = [
    {
        name: 'lets a split follow its entry into the merge',
        start: pair,
        steps: ({ phone, tablet, settled: ends }, delivery) => [
            tablet.merge,
            phone.split('tx-expense', [6, 4]),
            phone.push,
            tablet.pull(delivery),
            tablet.undo,
            tablet.expectAmounts('tx-expense', SPLIT),
            ends(SEPARATE)
        ]
    },
    {
        name: 'keeps an amount changed in place after both devices undid the merge',
        start: settled(refundMerged),
        steps: ({ phone, tablet, both }, delivery) => [
            both(device => device.undo),
            phone.push,
            tablet.editAmount('rf-refund-0'),
            tablet.pull(delivery),
            tablet.expectAmounts('rf-refund-0', [EDITED_AMOUNT]),
            tablet.push,
            phone.pull(delivery),
            phone.expectAmounts('rf-refund-0', [EDITED_AMOUNT])
        ]
    },
    {
        name: 'takes the hand merge of a refund never uploaded here',
        start: refund,
        steps: ({ phone, tablet, settled: ends }, delivery) => [
            phone.forgetUpload,
            tablet.mergeRefund(),
            tablet.push,
            phone.pull(delivery),
            phone.expectState(REFUNDED),
            ends(REFUNDED)
        ]
    },
    {
        name: 'takes the generated merge of the other device for a pair never uploaded here',
        start: pair,
        steps: ({ phone, tablet, settled: ends }, delivery) => [
            phone.forgetUpload,
            tablet.merge,
            tablet.push,
            phone.pull(delivery),
            phone.expectState({ ...PAIRED, pending: 0 }),
            ends(PAIRED)
        ]
    },
    {
        name: 'keeps a pair merged and undone before its first upload separate',
        start: pair,
        steps: ({ phone, tablet, settled: ends }, delivery) => [
            phone.merge,
            phone.undo,
            phone.forgetUpload,
            tablet.merge,
            tablet.push,
            phone.pull(delivery),
            phone.expectState({ links: [] }),
            ends(SEPARATE)
        ]
    },
    {
        name: 'does not bring back the type of an undone refund with an unrelated edit',
        start: settled(refundMerged),
        steps: ({ phone, tablet, settled: ends }, delivery) => [
            tablet.undo,
            phone.comment('rf-expense'),
            phone.push,
            tablet.pull(delivery),
            tablet.expectState({ links: [], merges: [] }),
            ends(separate([-60 * AMOUNT]))
        ]
    }
];

describe('cloud-sync/entries of merged transactions', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('entries', it => {
        for (const testCase of cases) {
            it.effect.each(ORDERS)(`${testCase.name} %o`, delivery => runCase(testCase, delivery));
        }

        it.effect.each(ORDERS)('keeps the money right after every batch of a merge and of its undo %o', delivery =>
            Effect.gen(function* () {
                const { phone, tablet, cloud, settled: ends } = yield* pairMergedOnTablet;
                const applyEach = Effect.suspend(() =>
                    Effect.forEach(cloud.pull('device-a', delivery), batch =>
                        Effect.all([phone.apply(batch), phone.matchesLedger, phone.expectBalances([-AMOUNT, AMOUNT])])
                    )
                );

                yield* applyEach;
                yield* tablet.undo;
                yield* tablet.push;
                yield* applyEach;
                yield* ends(SEPARATE, delivery);
            })
        );

        it.effect.each([true, false])('does not double a split made after both devices undid the merge, deletion first %s', deletionFirst =>
            Effect.gen(function* () {
                const { phone, tablet, both, cloud, settled: ends } = yield* settled(mergedOnBoth(pair));

                yield* both(device => device.undo);
                yield* phone.push;
                yield* tablet.split('tx-expense', [6, 4]);

                const [{ records, deletions }] = cloud.pull('device-b');

                yield* tablet.apply(deletionFirst ? { records: [], deletions } : { records, deletions: [] });
                yield* tablet.apply(deletionFirst ? { records, deletions: [] } : { records: [], deletions });
                yield* tablet.expectAmounts('tx-expense', SPLIT);
                yield* ends(SEPARATE);
                yield* phone.expectAmounts('tx-expense', SPLIT);
            })
        );

        it.effect('takes the split of the other device on an untouched import', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange } = yield* pair;

                yield* phone.forgetUpload;
                yield* tablet.split('tx-expense', [6, 4]);
                yield* tablet.push;
                yield* phone.pull();
                yield* exchange;
                yield* both(device => device.expectAmounts('tx-expense', SPLIT));
            })
        );

        it.effect.each(['here', 'elsewhere'])('keeps a category chosen %s before the first upload', where =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange } = yield* pair;

                yield* phone.forgetUpload;

                const chosen = yield* chooseCategory(where === 'here' ? phone : tablet);

                yield* phone.pull();
                yield* tablet.comment('tx-expense');
                yield* tablet.push;
                yield* phone.pull();
                yield* exchange;
                expect(yield* both(categoriesOf)).toEqual([chosen, chosen]);
            })
        );

        it.effect('does not match two equal server entries to one local entry', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* pair;

                yield* phone.split('tx-expense', [5, 3]);
                yield* phone.forgetUpload;
                yield* tablet.split('tx-expense', [5, 5]);
                yield* tablet.push;
                yield* phone.pull();
                expect([
                    [5_000_000, 5_000_000],
                    [3_000_000, 5_000_000]
                ]).toContainEqual(yield* phone.amounts('tx-expense'));
                yield* exchanged();
            })
        );

        it.effect('takes a removed absorbed entry out of the cloud too', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* refund;
                const entryCount = phone.records('rf-expense').pipe(
                    Effect.flatMap(([record]) => entriesIn(record)),
                    Effect.map(rows => rows.length)
                );

                yield* phone.split('rf-refund-0', [499, 1]);
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.absorb('rf-expense', 'rf-refund-0', 'REFUND');
                yield* tablet.push;
                expect(yield* entryCount).toBe(3);
                yield* phone.edit('DELETE FROM transaction_entries WHERE amount = 1000000');
                yield* phone.pull();
                yield* phone.push;
                expect(yield* entryCount).toBe(2);
            })
        );

        it.effect('takes over the edited copy of a merge that this device made too', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange } = yield* pair;
                const chosen = yield* chooseCategory(tablet);

                yield* tablet.merge;
                yield* tablet.push;
                yield* phone.merge;
                expect(yield* categoriesOf(phone)).not.toEqual(chosen);
                yield* phone.receive('TRANSFER_PAIR');
                expect(yield* categoriesOf(phone)).toEqual(chosen);
                yield* exchange;
                expect(yield* both(categoriesOf)).toEqual([chosen, chosen]);
            })
        );

        it.effect('does not let an old copy beat a newer record of its source', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* pair;
                const [expense] = yield* phone.records('tx-expense');

                yield* tablet.merge;
                yield* tablet.push;

                const [merge] = yield* phone.records('TRANSFER_PAIR');

                yield* phone.merge;
                yield* phone.push;
                yield* phone.deliver(yield* editFirstEntry(expense, { amount: EDITED_AMOUNT }));
                yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
                yield* phone.deliver(editRecord(merge, { comment: 'lunch' }));
                yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
            })
        );

        it.effect('keeps the unsent edit of an absorbed entry when the merge gets a comment', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange } = yield* refund;

                yield* phone.mergeRefund();
                yield* phone.push;
                yield* tablet.pull();
                yield* phone.editAmount('rf-refund-0');
                yield* tablet.comment('rf-expense');
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectAmounts('rf-refund-0', [EDITED_AMOUNT]);
                yield* exchange;
                yield* both(device => device.expectAmounts('rf-refund-0', [EDITED_AMOUNT]));
            })
        );

        it.effect.each(ORDERS)('does not undo an edit of the other device by merging without editing %o', delivery =>
            Effect.gen(function* () {
                const { phone, tablet, both, settled: ends } = yield* pair;
                const entryIds = (device: Device) =>
                    device.column(`SELECT sync_id AS value FROM transaction_entries WHERE ${entriesOf('tx-expense')} ORDER BY 1`);

                yield* phone.split('tx-expense', [6, 4]);

                const expected = yield* entryIds(phone);

                yield* both(device => device.merge);
                yield* phone.push;
                yield* tablet.pull(delivery);
                expect(yield* entryIds(tablet)).toEqual(expected);
                yield* ends(PAIRED);
                expect(yield* both(entryIds)).toEqual([expected, expected]);
            })
        );

        it.effect.each([
            { first: 'tx-expense', last: 'tx-income' },
            { first: 'tx-income', last: 'tx-expense' }
        ])('does not count the end of a merge by sync as an edit %o', ({ first, last }) =>
            Effect.gen(function* () {
                const { phone, tablet, both, settle } = yield* settled(mergedOnBoth(pair));
                const merge = yield* phone.syncIdOf('TRANSFER_PAIR');

                yield* tablet.undo;
                yield* tablet.editAmount('tx-expense');
                yield* tablet.editAmount('tx-income');
                yield* tablet.push;
                yield* phone.receive(first);
                yield* phone.receive(merge);
                yield* phone.receive(last);
                yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
                yield* phone.expectAmounts('tx-income', [EDITED_AMOUNT]);
                yield* settle;
                yield* both(device => device.expectAmounts('tx-expense', [EDITED_AMOUNT]));
                yield* both(device => device.expectAmounts('tx-income', [EDITED_AMOUNT]));
            })
        );

        it.effect.each([
            { merge: 'TRANSFER_PAIR', source: 'tx-expense', start: pair.pipe(Effect.tap(({ tablet }) => tablet.merge)) },
            {
                merge: 'rf-expense',
                source: 'rf-refund-0',
                start: settled(refundMerged).pipe(
                    Effect.tap(({ phone, tablet, settle }) =>
                        Effect.gen(function* () {
                            yield* phone.undo;
                            yield* settle;
                            yield* tablet.run('UPDATE transactions SET refund_auto_pair_disabled = 0');
                            yield* settle;
                            yield* tablet.mergeRefund();
                        })
                    )
                )
            }
        ])('sends an edit again that reaches the unsent merge $merge', ({ merge, source, start }) =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* start;
                const sent = yield* editRevision(tablet, merge);

                yield* phone.editAmount(source);
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.expectAmounts(source, [EDITED_AMOUNT]);
                expect(yield* editRevision(tablet, merge)).toBeGreaterThan(sent);
            })
        );

        it.effect.each(['accounts', 'categories', 'tags'])('wakes a record on resume that waited for %s', table =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* pair;
                const tag = yield* phone.seed.tag('Trip');
                const [expense] = yield* phone.column<number>(`SELECT id AS value FROM transactions WHERE external_id = 'tx-expense'`);

                yield* phone.seed.transactionTag(expense, tag.id);
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.run(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                    SELECT sync_zone, sync_id, record_type, '${table}', (SELECT sync_id FROM ${table} LIMIT 1), 'waiting', payload
                    FROM sync_record WHERE sync_id = ?`,
                    yield* tablet.syncIdOf('tx-expense')
                );
                yield* tablet.expectCount('sync_pending', 1);
                yield* tablet.resume;
                yield* tablet.expectCount('sync_pending', 0);
            })
        );
    });
});
