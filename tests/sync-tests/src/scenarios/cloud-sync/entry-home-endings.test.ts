import { makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { PRECISION } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    incomeOnTablet,
    ORDERS,
    pair,
    PAIRED,
    pairMergedOnTablet,
    permute,
    refund,
    refundMerged,
    runCase,
    separate,
    startWith
} from '../../harness/cloud/merge-devices';
import { AMOUNT, byExternalId, EDITED_AMOUNT } from '../../harness/cloud/merge-edits';
import { editFirstEntry, editRecord, openRecord } from '../../harness/cloud/merge-records';
import { testDb } from '../../harness/scenario/test-db';

import type { MergeCaseInterface } from '../../harness/cloud/merge-devices';

type Start = Effect.Success<typeof pair>;

const INNER = '12222222-2222-5222-8222-222222222222';
const OUTER = '22222222-2222-5222-8222-222222222222';
const LATER = '32222222-2222-5222-8222-222222222222';
const JULY = new Date('2026-07-10T12:00:00Z');
const REMOVALS = ['soft', 'hard'] as const;
const LIVE = 'transactions WHERE deleted_at IS NULL AND sync_id =';

const pairAnd = (...extras: readonly string[]) =>
    startWith(device => [
        device.bank('tx-expense', { mcc: '4829' }),
        ...['tx-income', ...extras].map((externalId, index) => device.bank(externalId, { mcc: '4829', seconds: 5 + index }))
    ]);

const shareInner = ({ phone, tablet }: Start) =>
    Effect.all([phone.insertMerge(INNER, 'tx-expense', 'tx-income'), phone.push, tablet.pull()]);

const nameInner = ({ phone }: Start) => phone.run(`UPDATE transactions SET external_id = 'inner' WHERE sync_id = ?`, INNER);

const mergeOuter = ({ phone }: Start, createdAt?: Date) =>
    Effect.all([
        phone.insertMerge(OUTER, 'inner', 'income-2', createdAt),
        phone.run(`UPDATE transactions SET external_id = NULL WHERE external_id = 'inner'`)
    ]);

const generatedCases = [new Date(), JULY].flatMap(createdAt =>
    [true, false].flatMap(isUploaded => {
        const isLimit = createdAt === JULY && !isUploaded;
        const when = `${createdAt === JULY ? 'july' : 'now'} uploaded=${isUploaded}`;
        const endOnPhone = (devices: Start, endOnTablet: Effect.Effect<unknown, unknown>, balances: readonly number[]) =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = devices;

                yield* isUploaded ? phone.push : Effect.void;
                yield* endOnTablet;
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectBalances(balances);
                yield* exchanged({ balances: [...balances] });
            });

        return [
            ...REMOVALS.flatMap(how => [
                ...['tx-expense', 'tx-income'].map(externalId => ({
                    name: `a merge whose ${externalId} is deleted ${how}: ${when}`,
                    isLimit: isLimit && externalId === 'tx-expense',
                    run: Effect.gen(function* () {
                        const devices = yield* pair;

                        yield* devices.phone.insertMerge(INNER, 'tx-expense', 'tx-income', createdAt);
                        yield* endOnPhone(devices, devices.tablet.remove(externalId, how), [
                            externalId === 'tx-expense' ? AMOUNT : -AMOUNT
                        ]);
                    })
                })),
                {
                    name: `a nested merge whose inner expense is deleted ${how}: ${when}`,
                    isLimit,
                    run: Effect.gen(function* () {
                        const devices = yield* pairAnd('income-2');

                        yield* devices.phone.insertMerge(INNER, 'tx-expense', 'tx-income', createdAt);
                        yield* nameInner(devices);
                        yield* mergeOuter(devices, createdAt);
                        yield* endOnPhone(devices, devices.tablet.remove('tx-expense', how), [2 * AMOUNT]);
                    })
                }
            ]),
            {
                name: `an outer merge whose inner merge is undone elsewhere: ${when}`,
                isLimit,
                run: Effect.gen(function* () {
                    const devices = yield* pairAnd('income-2');

                    yield* devices.phone.insertMerge(INNER, 'tx-expense', 'tx-income', createdAt);
                    yield* devices.phone.push;
                    yield* devices.tablet.pull();
                    yield* nameInner(devices);
                    yield* mergeOuter(devices, createdAt);
                    yield* endOnPhone(devices, devices.tablet.unmerge(INNER), [-AMOUNT, 2 * AMOUNT]);
                })
            }
        ];
    })
);

const refusedRefund = refundMerged.pipe(
    Effect.tap(({ phone, tablet, both, settle }) =>
        Effect.gen(function* () {
            yield* settle;
            yield* both(device => device.undo);
            yield* tablet.push;
            yield* tablet.run(`UPDATE transactions SET refund_auto_pair_disabled = 0 WHERE external_id = 'rf-refund-0'`);
            yield* tablet.mergeRefund('other-expense');
            yield* tablet.push;
            yield* phone.refresh;
        })
    )
);

const refundWithOthers = startWith(device => [
    Effect.flatMap(device.accountId(), accountId =>
        device.seed.refundedExpense({ accountId, expenseAmount: 50 * AMOUNT, refundAmounts: [50 * AMOUNT], title: 'StoreX' })
    ),
    device.bank('second', { seconds: -285 * 86_400, amount: 60 * AMOUNT }),
    device.bank('third', { seconds: -284 * 86_400, amount: 60 * AMOUNT })
]);

const cases: readonly MergeCaseInterface[] = [
    {
        name: 'keeps a refund moved here when its old expense gets a peer comment',
        start: refundMerged.pipe(Effect.tap(({ settle }) => settle)),
        steps: ({ phone, tablet, exchanged }, delivery) => {
            const moved = { links: ['rf-refund-0 > other-expense'] };

            return [
                phone.undo,
                phone.mergeRefund('other-expense'),
                tablet.comment('rf-expense'),
                tablet.push,
                phone.pull(delivery),
                phone.expectState(moved),
                exchanged(moved)
            ];
        }
    },
    {
        name: 'ends an in-place merge whose only source was deleted here',
        start: refund,
        steps: ({ phone, tablet, exchanged }, delivery) => [
            tablet.mergeRefund(),
            tablet.push,
            phone.remove('rf-refund-0'),
            phone.pull(delivery),
            phone.expectState({ links: [], merges: [] }),
            exchanged({ links: [], merges: [] })
        ]
    },
    {
        name: 'ends a merge right after the pull when a source was deleted here',
        start: pairMergedOnTablet,
        steps: ({ phone, exchanged }, delivery) => [
            phone.remove('tx-income'),
            phone.pull(delivery),
            phone.expectState(separate([-AMOUNT])),
            exchanged(separate([-AMOUNT]), delivery)
        ]
    },
    {
        name: 'lets the uploaded one of two competing generated merges win right after the pull',
        start: incomeOnTablet,
        steps: ({ phone, tablet, both }, delivery) => [
            phone.bank('tx-income', { mcc: '4829', seconds: 5 }),
            tablet.run(`UPDATE transaction_entries SET external_id = 'tx-other' WHERE external_id = 'tx-income'`),
            tablet.run(`UPDATE transactions SET external_id = 'tx-other' WHERE external_id = 'tx-income'`),
            both(device => device.merge),
            phone.push,
            tablet.pull(delivery),
            Effect.flatMap(phone.syncIdOf('TRANSFER_PAIR'), winner => tablet.expectCount(`${LIVE} '${winner}'`, 1)),
            tablet.expectState({ ...PAIRED, balances: [-AMOUNT, 2 * AMOUNT] }),
            tablet.matchesLedger
        ]
    },
    {
        name: 'keeps one refund merge when both devices merged the refund again',
        start: refusedRefund,
        steps: ({ phone, both, settle }, delivery) => [
            phone.mergeRefund(),
            phone.pull(delivery),
            phone.expectState({ merges: ['REFUND'] }),
            settle,
            both(device => device.expectState({ merges: ['REFUND'], outbox: [] }))
        ]
    },
    {
        name: 'ends a refused refund merge, not only its source',
        start: refusedRefund,
        steps: ({ phone, both, settle }, delivery) => [
            phone.pull(delivery),
            phone.expectState({ merges: [] }),
            settle,
            both(device => device.expectState({ merges: [], outbox: [] }))
        ]
    }
];

describe('cloud-sync/ending merges', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('endings', it => {
        for (const { name, isLimit, run } of generatedCases) {
            if (isLimit) {
                it.effect.fails(`limit 8: counts wrongly for ${name}`, () => run);
            } else {
                it.effect(`ends ${name}`, () => run);
            }
        }

        for (const testCase of cases) {
            it.effect.each(ORDERS)(`${testCase.name} %o`, delivery => runCase(testCase, delivery));
        }

        it.effect.each(REMOVALS)('does not keep a merge for a separated source that the user deletes: %s', how =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* pairMergedOnTablet;

                yield* phone.receive('TRANSFER_PAIR', 'tx-expense');

                const income = yield* phone.records('tx-income');

                yield* phone.remove('tx-expense', how);
                yield* phone.push;
                yield* phone.deliver(...income);
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.expectBalances([AMOUNT]);
                yield* exchanged({ balances: [AMOUNT] });
            })
        );

        it.effect('does not upload an ended merge as a parent while its newer record waits', () =>
            Effect.gen(function* () {
                const devices = yield* pair;
                const { phone, tablet, exchanged } = devices;

                yield* shareInner(devices);

                const [merge] = yield* phone.records(INNER);

                yield* phone.deliver(editRecord(yield* editFirstEntry(merge, { categorySyncId: OUTER }), { comment: 'lunch' }));
                yield* phone.expectCount('sync_pending', 1);
                yield* tablet.remove('tx-income');
                yield* tablet.push;
                yield* phone.receive('tx-income');
                yield* phone.expectState({ merges: [], pending: 0 });
                yield* exchanged({ balances: [-AMOUNT], entriesOfDeleted: 1 });
            })
        );

        it.effect('does not read a merge that sync ends here as an undo of the merge that follows', () =>
            Effect.gen(function* () {
                const devices = yield* pairAnd('income-2', 'income-3');
                const { phone, tablet, exchanged } = devices;

                yield* shareInner(devices);
                yield* phone.unmerge(INNER);
                yield* phone.insertMerge(OUTER, 'tx-expense', 'income-2');
                yield* tablet.unmerge(INNER);
                yield* tablet.remove('tx-income');
                yield* tablet.remove('income-2');
                yield* tablet.insertMerge(LATER, 'tx-expense', 'income-3');
                yield* tablet.comment('income-3');
                yield* tablet.push;
                yield* phone.receive('income-2');
                yield* phone.pull();
                yield* phone.expectCount(`${LIVE} '${LATER}'`, 1);
                yield* exchanged({ links: ['income-3 > TRANSFER_PAIR', 'tx-expense > TRANSFER_PAIR'] });
            })
        );

        it.effect('leaves no parent change behind when a source moves to the merge of the other device', () =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* pairAnd('income-2');

                yield* phone.insertMerge(INNER, 'tx-expense', 'tx-income');
                yield* tablet.insertMerge(OUTER, 'tx-expense', 'income-2');
                yield* tablet.push;
                yield* phone.receive(OUTER, 'tx-expense');
                yield* phone.receive('income-2');
                yield* phone.expectCount(`${LIVE} '${OUTER}'`, 1);
                yield* phone.expectCount(
                    `sync_outbox WHERE sync_id = '${yield* phone.syncIdOf('tx-expense')}' AND changed_columns LIKE '%consolidation_parent%'`,
                    0
                );
                yield* exchanged({ links: ['income-2 > TRANSFER_PAIR', 'tx-expense > TRANSFER_PAIR'] });
            })
        );

        it.effect.each([
            [[OUTER, 'tx-expense', 'income-2']],
            [[OUTER, 'tx-expense'], ['income-2']],
            [['tx-expense', OUTER], ['income-2']],
            [['income-2'], [OUTER, 'tx-expense']],
            [['tx-expense'], ['income-2'], [OUTER]]
        ])('keeps a real undo while its source is separated %j', steps =>
            Effect.gen(function* () {
                const devices = yield* pairAnd('income-2');
                const { phone, tablet, exchanged } = devices;

                yield* shareInner(devices);
                yield* phone.unmerge(INNER);
                yield* tablet.unmerge(INNER);
                yield* tablet.insertMerge(OUTER, 'tx-expense', 'income-2');
                yield* tablet.push;
                yield* Effect.forEach(steps, labels => phone.receive(...labels));
                yield* phone.expectCount(
                    `transactions WHERE external_id = 'tx-expense' AND consolidation_parent_transaction_id IS NOT NULL`,
                    0
                );
                yield* exchanged(separate([-AMOUNT, 2 * AMOUNT]));
            })
        );

        it.effect.each(REMOVALS)('does not read an in-place merge ended by a deletion elsewhere as an undo of the next one: %s', how =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* refund;
                const moved = { links: ['rf-refund-0 > other-expense'], merges: ['REFUND'] };

                yield* phone.mergeRefund();
                yield* tablet.remove('rf-expense', how);
                yield* tablet.mergeRefund('other-expense');
                yield* tablet.push;
                yield* phone.receive('rf-expense');
                yield* phone.pull();
                yield* phone.expectState(moved);
                yield* exchanged(moved);
            })
        );

        it.effect('keeps two in-place merges that swapped their sources elsewhere', () =>
            Effect.gen(function* () {
                const type = 'MANUAL_EXPENSE_DUPLICATE';
                const swapped = { links: ['hand-0 > bank-1', 'hand-1 > bank-0'], merges: [type, type] };

                for (const order of permute(['bank-0', 'bank-1', 'hand-0', 'hand-1'])) {
                    yield* resetTestDb(testDb);

                    const { phone, tablet, exchanged } = yield* startWith(device =>
                        ['bank-0', 'bank-1', 'hand-0', 'hand-1'].map((externalId, index) =>
                            device.bank(externalId, { seconds: (index % 2) * 86_400 })
                        )
                    );

                    yield* phone.absorb('bank-0', 'hand-0', type);
                    yield* phone.absorb('bank-1', 'hand-1', type);
                    yield* phone.push;
                    yield* tablet.pull();
                    yield* tablet.undo;
                    yield* tablet.absorb('bank-0', 'hand-1', type);
                    yield* tablet.absorb('bank-1', 'hand-0', type);
                    yield* tablet.push;

                    const { balances } = yield* tablet.state;

                    yield* Effect.forEach(order, externalId => phone.receive(externalId));
                    yield* phone.expectState({ ...swapped, balances });
                    yield* exchanged({ ...swapped, balances });
                }
            })
        );

        it.effect.each(REMOVALS)('leaves no parent change behind when the merge of an unsent source is deleted: %s', how =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* refundWithOthers;
                const moved = { links: ['rf-refund-0 > third'] };

                yield* phone.mergeRefund();
                yield* phone.push;
                yield* tablet.pull();

                const merged = yield* phone.syncIdOf('rf-expense');

                yield* phone.unmerge(merged);
                yield* phone.mergeRefund('second');
                yield* tablet.unmerge(merged);
                yield* tablet.remove('second', how);
                yield* tablet.mergeRefund('third');
                yield* tablet.push;
                yield* phone.receive('second');
                yield* phone.expectCount(`sync_outbox WHERE changed_columns LIKE '%consolidation_parent%'`, 0);
                yield* phone.pull();
                yield* phone.expectState(moved);
                yield* exchanged(moved);
            })
        );

        it.effect('keeps an unsent amount over the peer amount when sync ends the merge', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* pair;

                yield* phone.editAmount('tx-expense');
                yield* phone.insertMerge(INNER, 'tx-expense', 'tx-income');
                yield* tablet.remove('tx-income');
                yield* tablet.push;
                yield* phone.pull();
                yield* tablet.editAmount('tx-expense', 5 * PRECISION);
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
            })
        );

        it.effect('ends a generated merge nested in an in-place merge when its source is deleted', () =>
            Effect.gen(function* () {
                const devices = yield* pairAnd('bank-0', 'hand-0');
                const { phone, tablet } = devices;

                yield* phone.insertMerge(INNER, 'tx-expense', 'tx-income');
                yield* nameInner(devices);
                yield* phone.absorb('bank-0', 'hand-0', 'MANUAL_EXPENSE_DUPLICATE');
                yield* phone.run(
                    `UPDATE transactions SET consolidation_parent_transaction_id = ${byExternalId('bank-0')} WHERE external_id = 'inner'`
                );
                yield* phone.run(`UPDATE transactions SET external_id = NULL WHERE external_id = 'inner'`);
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.remove('tx-income');
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectState({ merges: [], links: [] });
            })
        );

        it.effect('does not turn a queued deletion of a merge into a save', () =>
            Effect.gen(function* () {
                const { phone, settle } = yield* pairMergedOnTablet;

                yield* settle;

                const [merge] = yield* phone.records('TRANSFER_PAIR');
                const { recordName } = openRecord(merge);

                yield* phone.run(
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                    SELECT 'Transaction', sync_zone, sync_id, 'DELETE', '[]' FROM transactions WHERE sync_id = ?`,
                    recordName
                );
                yield* phone.deliver(editRecord(merge, { comment: 'lunch' }));

                expect(yield* phone.column(`SELECT operation AS value FROM sync_outbox WHERE sync_id = '${recordName}'`)).toEqual([
                    'DELETE'
                ]);
            })
        );
    });
});
