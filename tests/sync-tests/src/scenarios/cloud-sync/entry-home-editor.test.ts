import { makeTestDbLayer } from '@budgie-at/test-kit';
import { CategorySourceEnum, PRECISION } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { refundMerged, startWith } from '../../harness/cloud/merge-devices';
import { entriesOf } from '../../harness/cloud/merge-edits';

import type { EditorSaveInterface } from '../../harness/cloud/merge-edits';

const RULED = { category: 'Ruled', source: CategorySourceEnum.RULE };
const CUSTOM = { category: 'Custom' };
const COMMENT = { comment: 'lunch' };

interface EditorCaseInterface {
    readonly name: string;
    readonly before?: EditorSaveInterface;
    readonly one: EditorSaveInterface;
    readonly other: EditorSaveInterface;
    readonly amounts?: readonly number[];
    readonly categories?: readonly string[];
}

const cases: readonly EditorCaseInterface[] = [
    { name: 'an amount and a category', one: { amounts: [77] }, other: CUSTOM, amounts: [77], categories: ['Custom USER'] },
    { name: 'an amount and a rule category', one: { amounts: [77] }, other: RULED, amounts: [77], categories: ['Ruled RULE'] },
    {
        name: 'an amount and a rule category over a chosen one',
        before: { category: 'Other' },
        one: { amounts: [77] },
        other: RULED,
        amounts: [77],
        categories: ['Ruled RULE']
    },
    {
        name: 'an amount with a category and a comment',
        before: { category: 'Other' },
        one: { amounts: [77], ...CUSTOM },
        other: COMMENT,
        amounts: [77],
        categories: ['Custom USER']
    },
    { name: 'an amount and a comment', one: { amounts: [77] }, other: COMMENT, amounts: [77] },
    { name: 'a category and a comment', one: CUSTOM, other: COMMENT, categories: ['Custom USER'] },
    { name: 'a rule category and a comment', one: RULED, other: COMMENT, categories: ['Ruled RULE'] },
    { name: 'a comment and another comment', one: COMMENT, other: { comment: 'dinner' } },
    { name: 'a chosen category and a rule category', one: CUSTOM, other: RULED, categories: ['Custom USER'] },
    {
        name: 'an amount with a rule category and a chosen category',
        one: { amounts: [77], ...RULED },
        other: CUSTOM,
        amounts: [77],
        categories: ['Custom USER']
    },
    { name: 'the same amount twice', one: { amounts: [77] }, other: { amounts: [77] }, amounts: [77] },
    { name: 'a split and a comment', one: { amounts: [30, 47] }, other: COMMENT, amounts: [30, 47] },
    { name: 'a split and a category', one: { amounts: [30, 47] }, other: CUSTOM, amounts: [30, 47] },
    {
        name: 'an amount in a split and a comment',
        before: { amounts: [4, 6], category: 'Other' },
        one: { amounts: [4, 8] },
        other: COMMENT,
        amounts: [4, 8],
        categories: ['Other USER', 'Other USER']
    },
    {
        name: 'a category in a split and a comment',
        before: { amounts: [4, 6], category: 'Other' },
        one: CUSTOM,
        other: COMMENT,
        amounts: [4, 6],
        categories: ['Custom USER', 'Custom USER']
    },
    {
        name: 'an amount and a category in a split',
        before: { amounts: [4, 6], category: 'Other' },
        one: { amounts: [4, 8] },
        other: CUSTOM,
        amounts: [4, 8],
        categories: ['Custom USER', 'Custom USER']
    }
];

const starts = [
    { state: 'unmerged', target: 'tx-expense', start: startWith(device => [device.bank('tx-expense')]) },
    { state: 'merged', target: 'rf-expense', start: refundMerged.pipe(Effect.tap(({ settle }) => settle)) }
];

const accountCases = (['same-currency', 'other-currency'] as const).flatMap(account =>
    [
        { name: 'an amount', save: { amounts: [77] } },
        { name: 'a category', save: CUSTOM },
        { name: 'a comment', save: COMMENT }
    ].map(edited => ({ account, edited, isWhole: account === 'other-currency' }))
);

interface SplitCaseInterface extends Pick<EditorCaseInterface, 'name' | 'before' | 'categories'> {
    readonly isMoveOnPhone: boolean;
    readonly isPhoneFirst: boolean;
    readonly currency?: string;
    readonly move: EditorSaveInterface;
    readonly amounts: readonly number[];
}

const editorFirst = { isMoveOnPhone: true, isPhoneFirst: false };
const splitCases: readonly SplitCaseInterface[] = [
    ...[true, false].flatMap(isMoveOnPhone =>
        [true, false].map(isPhoneFirst => ({ name: 'account only', isMoveOnPhone, isPhoneFirst, move: {}, amounts: [30, 47] }))
    ),
    { ...editorFirst, name: 'competing amount', move: { amounts: [88] }, amounts: [88] },
    { ...editorFirst, name: 'competing category', move: CUSTOM, amounts: [10], categories: ['Custom USER'] },
    { ...editorFirst, name: 'different currency', currency: 'JPY', move: {}, amounts: [10] },
    {
        ...editorFirst,
        name: 'confirmed category',
        before: RULED,
        move: { category: 'Ruled' },
        amounts: [30, 47],
        categories: ['Ruled RULE', 'Ruled USER']
    }
];

const ACCOUNTS_OF = (externalId: string) => `SELECT DISTINCT a.external_id || '|' || f.external_id AS value FROM transaction_entries e
    INNER JOIN transactions t ON t.id = COALESCE(e.original_transaction_id, e.transaction_id)
    INNER JOIN accounts a ON a.id = e.account_id INNER JOIN accounts f ON f.id = t.from_account_id WHERE ${entriesOf(externalId)}`;

const startCase = ({ start, target }: (typeof starts)[number], before: EditorSaveInterface = {}) =>
    Effect.gen(function* () {
        const devices = yield* start;

        yield* Effect.forEach(['Custom', 'Ruled', 'Other'], title => devices.phone.seed.category(title));
        yield* devices.phone.save(target, before, 60);
        yield* devices.exchange;

        return devices;
    });

const toMicroUnits = (amounts: readonly number[]) => amounts.map(amount => amount * PRECISION);

describe('cloud-sync/saves in the editor on both devices', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('editor', it => {
        for (const testCase of cases) {
            const deliveries = starts.flatMap(start =>
                [true, false].flatMap(isOneOnPhone => [true, false].map(isPhoneFirst => ({ ...start, isOneOnPhone, isPhoneFirst })))
            );

            it.effect.each(deliveries)(`${testCase.name}, $state, on the phone $isOneOnPhone, phone first $isPhoneFirst`, delivery =>
                Effect.gen(function* () {
                    const { target, isOneOnPhone, isPhoneFirst } = delivery;
                    const { phone, tablet, cloud, exchanged } = yield* startCase(delivery, testCase.before);
                    const amounts = isDefined(testCase.amounts) ? toMicroUnits(testCase.amounts) : yield* phone.amounts(target);
                    const [leading, trailing] = isPhoneFirst ? [phone, tablet] : [tablet, phone];

                    cloud.isStrict = true;

                    yield* phone.save(target, isOneOnPhone ? testCase.one : testCase.other, 120);
                    yield* tablet.save(target, isOneOnPhone ? testCase.other : testCase.one, 180);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* trailing.expectAmounts(target, amounts);
                    yield* trailing.matchesLedger;
                    yield* exchanged();

                    for (const device of [phone, tablet]) {
                        yield* device.expectAmounts(target, amounts);

                        if (isDefined(testCase.categories)) {
                            expect(yield* device.categories(target)).toEqual(testCase.categories);
                        }
                    }
                })
            );
        }

        it.effect.each(starts.flatMap(start => [true, false].map(isPhoneFirst => ({ ...start, isPhoneFirst }))))(
            'the device that uploads last wins when both changed the amount and the category, $state, phone first $isPhoneFirst',
            delivery =>
                Effect.gen(function* () {
                    const { phone, tablet, exchanged } = yield* startCase(delivery);
                    const [leading, trailing] = delivery.isPhoneFirst ? [phone, tablet] : [tablet, phone];

                    yield* leading.save(delivery.target, { amounts: [77], category: 'Other' }, 120);
                    yield* trailing.save(delivery.target, { amounts: [88], category: 'Custom' }, 180);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* exchanged();
                    yield* phone.expectAmounts(delivery.target, toMicroUnits([88]));
                    expect(yield* phone.categories(delivery.target)).toEqual(['Custom USER']);
                })
        );

        it.effect.each(
            starts.flatMap(start =>
                accountCases.flatMap(testCase =>
                    [true, false].flatMap(isMoveOnPhone =>
                        [true, false].map(isPhoneFirst => ({ ...start, ...testCase, isMoveOnPhone, isPhoneFirst }))
                    )
                )
            )
        )(
            'the account changed to $account ($edited.name there), $state, moved on the phone $isMoveOnPhone, phone first $isPhoneFirst',
            ({ account, edited, isWhole, isMoveOnPhone, isPhoneFirst, ...start }) =>
                Effect.gen(function* () {
                    const { target } = start;
                    const { phone, tablet, cloud, exchange, exchanged } = yield* startCase(start);
                    const [mover, editor] = isMoveOnPhone ? [phone, tablet] : [tablet, phone];
                    const [leading, trailing] = isPhoneFirst ? [phone, tablet] : [tablet, phone];
                    const [amount] = yield* phone.amounts(target);
                    const kept = isWhole && 'amounts' in edited.save ? trailing : null;

                    cloud.isStrict = true;

                    yield* phone.openAccount('mono-new', account === 'other-currency' ? 'JPY' : undefined);
                    yield* exchange;
                    yield* mover.save(target, { account: 'mono-new' }, 120);
                    yield* editor.save(target, edited.save, 180);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* exchanged();

                    const isMoved = kept !== editor;
                    const isEdited = kept !== mover;
                    const expectedAmount = 'amounts' in edited.save && isEdited ? edited.save.amounts[0] * PRECISION : amount;
                    const expectedAccount = isMoved ? 'mono-new' : 'mono-from';

                    for (const device of [phone, tablet]) {
                        yield* device.expectAmounts(target, [expectedAmount]);
                        expect(yield* device.column(ACCOUNTS_OF(target))).toEqual([`${expectedAccount}|${expectedAccount}`]);
                    }
                })
        );

        it.effect.each(splitCases)(
            'a split on one account and a move elsewhere ($name), moved on the phone $isMoveOnPhone, phone first $isPhoneFirst',
            ({ isMoveOnPhone, isPhoneFirst, move, amounts, ...testCase }) =>
                Effect.gen(function* () {
                    const { phone, tablet, cloud, exchange, exchanged } = yield* startCase(starts[0], testCase.before);
                    const [mover, editor] = isMoveOnPhone ? [phone, tablet] : [tablet, phone];
                    const [leading, trailing] = isPhoneFirst ? [phone, tablet] : [tablet, phone];
                    const expectSplitResult = Effect.fnUntraced(function* (device: typeof phone) {
                        yield* device.expectAmounts('tx-expense', toMicroUnits(amounts));
                        expect(yield* device.column(ACCOUNTS_OF('tx-expense'))).toEqual(['mono-new|mono-new']);

                        if (isDefined(testCase.categories)) {
                            expect(yield* device.categories('tx-expense')).toEqual(testCase.categories);
                        }
                    });

                    cloud.isStrict = true;

                    yield* phone.openAccount('mono-new', testCase.currency);
                    yield* exchange;
                    yield* mover.save('tx-expense', { account: 'mono-new', ...move }, 120);
                    yield* editor.save('tx-expense', { amounts: [30, 47] }, 180);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* expectSplitResult(trailing);
                    yield* trailing.matchesLedger;
                    yield* exchanged();
                    yield* Effect.forEach([phone, tablet], expectSplitResult);
                })
        );
    });
});
