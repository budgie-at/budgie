import { makeTestDbLayer } from '@budgie-at/test-kit';
import { ExternalSourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT, EDITED_AMOUNT } from '../../harness/cloud/merge-edits';

import type { editsOf, readsOf } from '../../harness/cloud/merge-edits';

type Edits = ReturnType<typeof editsOf>;
type Step = (device: Edits) => Effect.Effect<unknown, unknown>;

interface NestingCaseInterface {
    readonly name: string;
    readonly rows: readonly Step[];
    readonly merges: readonly Step[];
    readonly links: readonly string[];
    readonly leaf: string;
    readonly expected: {
        readonly deleted: readonly number[];
        readonly deletedInMerge?: readonly number[];
        readonly undone: readonly number[];
        readonly edited: readonly number[];
    };
}

interface DeletionCaseInterface extends Pick<NestingCaseInterface, 'name' | 'rows' | 'merges' | 'leaf'> {
    readonly balances: readonly number[];
    readonly links?: readonly string[];
    readonly types?: readonly string[];
}

const manual =
    (title: string, externalSource: ExternalSourceEnum, seconds: number, externalId?: string): Step =>
    device =>
        Effect.gen(function* () {
            yield* device.seed.manualExpense({
                accountId: yield* device.accountId(),
                amount: AMOUNT,
                operatedAt: new Date(OPERATED_AT.getTime() + seconds * 1000),
                title,
                externalSource,
                ...(externalId !== undefined && { externalId })
            });
            yield* device.refresh;
        });

const capture = (externalId?: string) => manual('capture', ExternalSourceEnum.APPLE_PAY_AUTOMATION, 60, externalId);
const receipt = (title: string, externalId?: string) => manual(title, ExternalSourceEnum.RECEIPT, 0, externalId);
const bank: Step = device => device.bank('tx-expense', { mcc: '4829' });
const income =
    (externalId: string, seconds: number): Step =>
    device =>
        device.bank(externalId, { mcc: '4829', seconds });
const importedIncome: Step = device =>
    Effect.andThen(
        income('tx-income-2', 10)(device),
        device.run(`UPDATE transactions SET external_source = '${ExternalSourceEnum.CSV}' WHERE external_id = 'tx-income-2'`)
    );
const consolidate: Step = device => device.consolidate;
const runAll = (device: Edits, steps: readonly Step[]) => Effect.forEach(steps, step => step(device), { discard: true });
const nestInNewMerge: Step = device =>
    runAll(device, [
        () =>
            device.run(`UPDATE transactions SET external_id = 'legacy' WHERE deleted_at IS NULL AND consolidation_type = 'TRANSFER_PAIR'`),
        consolidate,
        () => device.run(`UPDATE transactions SET external_id = NULL WHERE external_id = 'legacy'`)
    ]);
const pair: Step = device => device.insertMerge('pair', 'tx-expense', 'tx-income');

const captureChains = [undefined, 'capture-1'].map((externalId): NestingCaseInterface => ({
    name: `capture chain, ${externalId === undefined ? 'no id' : 'with id'}`,
    rows: [receipt('receipt', 'receipt-1'), capture(externalId)],
    merges: [consolidate, bank, consolidate],
    links: [`${externalId ?? 'capture'} > receipt-1`, 'receipt-1 > tx-expense'],
    leaf: externalId ?? 'capture',
    expected: { deleted: [-AMOUNT], undone: [-2 * AMOUNT], edited: [-AMOUNT] }
}));

const nestings: readonly NestingCaseInterface[] = [
    ...captureChains,
    {
        name: 'three in-place merges',
        rows: [receipt('paper'), capture('capture-1')],
        merges: [consolidate, receipt('receipt', 'receipt-1'), consolidate, bank, consolidate],
        links: ['capture-1 > receipt-1', 'paper > capture-1', 'receipt-1 > tx-expense'],
        leaf: 'paper',
        expected: { deleted: [-AMOUNT], undone: [-2 * AMOUNT], edited: [-AMOUNT] }
    },
    {
        name: 'an in-place merge in a generated one',
        rows: [capture('capture-1'), bank],
        merges: [consolidate, income('tx-income', 5), pair],
        links: ['capture-1 > tx-expense', 'tx-expense > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'],
        leaf: 'capture-1',
        expected: { deleted: [-AMOUNT, AMOUNT], undone: [-2 * AMOUNT, AMOUNT], edited: [-AMOUNT, AMOUNT] }
    },
    {
        name: 'three levels, in-place inside two generated ones',
        rows: [capture('capture-1'), bank],
        merges: [consolidate, income('tx-income', 5), pair, importedIncome, nestInNewMerge],
        links: [
            'capture-1 > tx-expense',
            'merged > TRANSFER_PAIR',
            'tx-expense > TRANSFER_PAIR',
            'tx-income > TRANSFER_PAIR',
            'tx-income-2 > TRANSFER_PAIR'
        ],
        leaf: 'capture-1',
        expected: {
            deleted: [-AMOUNT, 2 * AMOUNT],
            deletedInMerge: [-AMOUNT, AMOUNT],
            undone: [-AMOUNT, 2 * AMOUNT],
            edited: [-AMOUNT, AMOUNT]
        }
    },
    {
        name: 'a generated merge in a generated one',
        rows: [bank, income('tx-income', 5)],
        merges: [consolidate, importedIncome, nestInNewMerge],
        links: [
            'EXPENSE tx-expense > TRANSFER_PAIR',
            'tx-expense > TRANSFER_PAIR',
            'tx-income > TRANSFER_PAIR',
            'tx-income-2 > TRANSFER_PAIR'
        ],
        leaf: 'tx-expense',
        expected: { deleted: [2 * AMOUNT], undone: [-AMOUNT, 2 * AMOUNT], edited: [-AMOUNT, AMOUNT] }
    }
];

const refunds =
    (count: number): Step =>
    device =>
        Effect.flatMap(device.accountId(), accountId =>
            device.seed.refundedExpense({
                accountId,
                expenseAmount: 3 * AMOUNT,
                refundAmounts: Array.from({ length: count }, () => AMOUNT),
                title: 'StoreX'
            })
        );
const mergeRefund =
    (index: number): Step =>
    device =>
        device.mergeRefund('rf-expense', `rf-refund-${index}`);
const captureOfReceipt = { rows: [receipt('receipt', 'receipt-1'), capture('capture-1')], leaf: 'capture-1' };
const captureInPair = { rows: [capture('capture-1'), bank], leaf: 'capture-1' };
const bankPair = { rows: [bank, income('tx-income', 5)], merges: [consolidate] };
const nestedPair = { ...bankPair, merges: [consolidate, importedIncome, nestInNewMerge] };

const deletions: readonly DeletionCaseInterface[] = [
    { name: 'the only capture of a receipt', ...captureOfReceipt, merges: [consolidate], balances: [-AMOUNT] },
    {
        name: 'the capture of a receipt in a bank expense',
        ...captureOfReceipt,
        merges: [consolidate, bank, consolidate],
        balances: [-AMOUNT],
        links: ['receipt-1 > tx-expense'],
        types: ['MANUAL_EXPENSE_DUPLICATE']
    },
    {
        name: 'one of two refunds',
        rows: [refunds(2)],
        merges: [mergeRefund(0), mergeRefund(1)],
        leaf: 'rf-refund-0',
        balances: [-2 * AMOUNT],
        links: ['rf-refund-1 > rf-expense'],
        types: ['REFUND']
    },
    { name: 'the only refund', rows: [refunds(1)], merges: [mergeRefund(0)], leaf: 'rf-refund-0', balances: [-3 * AMOUNT] },
    { name: 'the income of a transfer', ...bankPair, leaf: 'tx-income', balances: [-AMOUNT] },
    { name: 'the expense of a transfer', ...bankPair, leaf: 'tx-expense', balances: [AMOUNT] },
    {
        name: 'the only capture of an expense in a transfer',
        ...captureInPair,
        merges: [consolidate, income('tx-income', 5), pair],
        balances: [-AMOUNT, AMOUNT],
        links: ['tx-expense > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'],
        types: ['TRANSFER_PAIR']
    },
    {
        name: 'an expense merged with a capture in a transfer',
        ...captureInPair,
        merges: [consolidate, income('tx-income', 5), pair],
        leaf: 'tx-expense',
        balances: [-2 * AMOUNT, AMOUNT]
    },
    { name: 'the expense of a transfer in a transfer', ...nestedPair, leaf: 'tx-expense', balances: [2 * AMOUNT] }
];

const deletionRows = deletions.flatMap(deletion => [
    { ...deletion, kind: 'with a bank ID', forget: [] },
    {
        ...deletion,
        kind: 'without a bank ID',
        forget: [
            (device: Edits) =>
                device.run('UPDATE transactions SET title = external_id, external_id = NULL WHERE external_id = ?', deletion.leaf)
        ]
    }
]);

const expectNoEmptyMerge = (device: Pick<ReturnType<typeof readsOf>, 'column'>) =>
    Effect.map(
        device.column<string>(
            `SELECT sync_id AS value FROM transactions t WHERE consolidation_type = 'MANUAL_EXPENSE_DUPLICATE' AND deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM transactions s WHERE s.consolidation_parent_transaction_id = t.id AND s.deleted_at IS NULL)`
        ),
        ids => void expect(ids).toEqual([])
    );

const acts = {
    deleted: (tablet: Edits, { leaf }: NestingCaseInterface) => tablet.removeNamed(leaf),
    undone: (tablet: Edits) => tablet.undo,
    edited: (tablet: Edits, { leaf, name }: NestingCaseInterface) =>
        Effect.andThen(
            tablet.run(`UPDATE transactions SET comment = 'lunch' WHERE COALESCE(external_id, title) = ?`, leaf),
            name.includes('generated')
                ? Effect.void
                : tablet.edit(
                      `UPDATE transaction_entries SET amount = ${EDITED_AMOUNT}
                      WHERE COALESCE(original_transaction_id, transaction_id) = (SELECT id FROM transactions WHERE COALESCE(external_id, title) = ?)`,
                      leaf
                  )
        )
};

const rows = nestings.flatMap(nesting =>
    (['deleted', 'undone', 'edited'] as const).flatMap(act =>
        (['tablet pushes first', 'phone pushes first'] as const).flatMap(order =>
            [true, false]
                .filter(isInnerShared => isInnerShared || act !== 'undone')
                .map(isInnerShared => ({ name: nesting.name, nesting, act, order, isInnerShared }))
        )
    )
);

describe('cloud-sync/nested merges', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('nestings', it => {
        it.effect.each(rows)('$name: a leaf $act on the other device, $order, inner shared $isInnerShared', row =>
            Effect.gen(function* () {
                const { nesting, act, order, isInnerShared } = row;
                const balances = [...((isInnerShared && act === 'deleted' && nesting.expected.deletedInMerge) || nesting.expected[act])];
                const { phone, tablet, exchanged } = yield* startWith(device => nesting.rows.map(step => step(device)));

                yield* runAll(phone, nesting.merges.slice(0, -1));
                yield* isInnerShared ? Effect.andThen(phone.push, tablet.pull()) : Effect.void;
                yield* runAll(phone, nesting.merges.slice(-1));
                yield* phone.expectState({ links: [...nesting.links] });
                yield* acts[act](tablet, nesting);

                if (order === 'phone pushes first') {
                    yield* phone.push;
                    yield* tablet.pull();
                }

                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectBalances(balances);
                yield* phone.matchesLedger;
                yield* exchanged({ balances });
                yield* expectNoEmptyMerge(phone);
                yield* expectNoEmptyMerge(tablet);
            })
        );

        it.effect.each(deletionRows)(
            '#2480 deletes $name $kind',
            ({ rows: seeded, merges, forget, leaf, balances, links = [], types = [] }) =>
                Effect.gen(function* () {
                    const { phone, exchanged } = yield* startWith(device => seeded.map(step => step(device)));
                    const expected = { balances: [...balances], links: [...links], merges: [...types] };

                    yield* runAll(phone, [...merges, ...forget]);
                    yield* phone.removeNamed(leaf);
                    yield* phone.expectState(expected);
                    yield* expectNoEmptyMerge(phone);
                    yield* exchanged(expected);
                })
        );

        it.effect('#2480 leaves no receipt on the bank expense when its merge is in a transfer', () =>
            Effect.gen(function* () {
                const { phone } = yield* startWith(device => [receipt('receipt', 'receipt-1')(device), bank(device)]);

                yield* phone.run(
                    `INSERT INTO transaction_receipts (transaction_id, fingerprint) SELECT id, 'synthetic' FROM transactions WHERE external_id = 'receipt-1'`
                );
                yield* runAll(phone, [consolidate, income('tx-income', 5), pair]);
                yield* phone.expectState({ links: ['receipt-1 > tx-expense', 'tx-expense > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'] });
                yield* phone.run(
                    `UPDATE transaction_entries SET category_source = 'MANUAL_EXPENSE_DUPLICATE' WHERE original_transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`
                );
                yield* phone.removeNamed('receipt-1');
                yield* phone.expectCount("transaction_entries WHERE category_source = 'MANUAL_EXPENSE_DUPLICATE'", 0);
                yield* phone.expectCount(
                    "transaction_receipts r INNER JOIN transactions t ON t.id = r.transaction_id WHERE t.external_id = 'tx-expense'",
                    0
                );
            })
        );

        it.effect.each([
            { account: 'mono-from', balance: 2 * AMOUNT },
            { account: 'mono-to', balance: -AMOUNT }
        ])('ends the outer merge before the inner one when the other device deletes $account', ({ account, balance }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* startWith(device => [bank(device), income('tx-income', 5)(device)]);

                yield* tablet.deleteAccount(account);
                yield* runAll(phone, [consolidate, importedIncome, nestInNewMerge]);
                yield* phone.expectCount("transactions WHERE consolidation_type = 'TRANSFER_PAIR' AND deleted_at IS NULL", 2);
                yield* tablet.push;
                yield* phone.pull();
                yield* phone.expectBalances([balance]);
                yield* phone.matchesLedger;
                yield* exchanged({ balances: [balance], links: [], merges: [] });
            })
        );
    });
});
