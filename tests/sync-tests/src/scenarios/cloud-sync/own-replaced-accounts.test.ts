import { AccountTypeEnum, convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';
import { TransactionDebtSettlementService } from '@budgie/ledger';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { byExternalId } from '../../harness/cloud/merge-edits';
import { makeFamilyZone, openOwnDevices, settleOwnDevices } from '../../harness/cloud/own-devices';
import { syncIdOf } from '../../harness/cloud/own-steps';
import { queryRows } from '../../harness/cloud/share-harness';

import type { OwnDevice } from '../../harness/cloud/own-devices';
import type { DB } from '@budgie/contracts';

type Edit = (device: OwnDevice) => Effect.Effect<unknown, unknown>;

const DAY = 86_400;
const LIVE_LINES = `SELECT a.sync_id AS account, a.deleted_at IS NULL AS isLive, SUM(CASE WHEN e.type = 'DEBIT' THEN e.amount ELSE -e.amount END) AS amount
    FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN accounts a ON a.id = e.account_id
    WHERE e.deleted_at IS NULL AND t.deleted_at IS NULL AND e.original_transaction_id IS NULL AND t.consolidation_parent_transaction_id IS NULL GROUP BY a.id ORDER BY a.sync_id`;

const readMoney = (database: DB) =>
    Effect.map(queryRows<{ readonly account: string; readonly isLive: number; readonly amount: number }>(database, LIVE_LINES), rows =>
        Object.fromEntries(
            rows.map(({ account, isLive, amount }) => [isLive === 1 ? account : `deleted ${account}`, convertFromMicroUnits(amount)])
        )
    );

const pay = (device: OwnDevice, account: string, externalId: string, amount: number, seconds: number) =>
    Effect.gen(function* () {
        const entry = { accountId: yield* device.accountId(account), amount: convertToMicroUnits(amount) };
        const payment = { externalId, operatedAt: new Date(Date.UTC(2026, 9, 1) + seconds * 1000) };

        yield* amount > 0
            ? device.seed.bankPairIncome(payment, entry)
            : device.seed.bankPairExpense(payment, { ...entry, amount: -entry.amount });
        yield* device.refresh;
    });

const editByUser =
    (edit: Edit): Edit =>
    device =>
        Effect.andThen(edit(device), device.run("UPDATE transactions SET updated_by = 'user' WHERE external_id = 'spent'"));

const editAmount = editByUser(device => device.editAmount('spent', convertToMicroUnits(7)));
const split = editByUser(device => device.split('spent', [4, 6]));
const transfer = editByUser(device => device.convertExpense('spent', 'savings'));
const merge: Edit = device => device.insertMerge(`merge-${device.name}`, 'spent', 'received');
const replace =
    (from: string, to: string): Edit =>
    device =>
        Effect.map(device.replaceAccount(from, to), count => void expect(count).toBe(1));
const replaceCard = replace('new-card', 'card');
const both =
    (first: Edit, second: Edit): Edit =>
    device =>
        Effect.andThen(first(device), second(device));

const describePayment: Edit = device => device.save('spent', { comment: 'lunch', category: 'Groceries' }, 60);
const archive: Edit = device => device.archive('new-card');
const removeThenArchive: Edit = both(device => device.remove('spent'), archive);
const replaceNext = replace('card', 'old-card');
const deleteCard: Edit = device => device.deleteAccount('new-card');
const payLater: Edit = device => pay(device, 'new-card', 'later', -5, 60);
const replaceBack = both(
    device => device.edit(`UPDATE transactions SET operated_at = operated_at + ${2 * DAY} WHERE external_id = 'older'`),
    replace('card', 'new-card')
);
const removeDuplicate: Edit = device =>
    Effect.forEach(['transactions WHERE id', 'transaction_entries WHERE transaction_id'], rows =>
        device.edit(`UPDATE ${rows.replace(' ', ' SET deleted_at = unixepoch() - 100 ')} = ${byExternalId('spent')}`)
    );
const moveToSavings = editByUser(device => device.move('spent', 'savings'));

const cases: readonly (readonly [string, Edit, Edit, Readonly<Record<string, number>>])[] = [
    ['a new amount', replaceCard, editAmount, { card: -10, savings: 10, 'old-card': -1 }],
    ['a split', replaceCard, split, { card: -13, savings: 10, 'old-card': -1 }],
    ['a merge', replaceCard, merge, { card: -13, savings: 10, 'old-card': -1 }],
    ['a merge with a split', replaceCard, both(merge, split), { card: -13, savings: 10, 'old-card': -1 }],
    ['a merge on both phones', both(merge, replaceCard), merge, { card: -13, savings: 10, 'old-card': -1 }],
    ['a payment that came later', replaceCard, payLater, { card: -18, savings: 10, 'old-card': -1 }],
    ['a payment added just before archiving', replaceCard, both(payLater, archive), { card: -18, savings: 10, 'old-card': -1 }],
    ['an archived account', replaceCard, archive, { card: -13, savings: 10, 'old-card': -1 }],
    ['an archived account with a transfer', replaceCard, both(transfer, archive), { card: -13, savings: 20, 'old-card': -1 }],
    ['an archived account with a split', replaceCard, both(split, archive), { card: -13, savings: 10, 'old-card': -1 }],
    ['a payment deleted before archiving', replaceCard, removeThenArchive, { card: -3, savings: 10, 'old-card': -1 }],
    ['a duplicate that an older version removed', replaceCard, both(payLater, removeDuplicate), { card: -8, savings: 10, 'old-card': -1 }],
    ['a duplicate removed before archiving', replaceCard, both(removeDuplicate, archive), { card: -3, savings: 10, 'old-card': -1 }],
    ['a replacement the other way round', replaceCard, replaceBack, { card: -13, savings: 10, 'old-card': -1 }],
    ['a second replacement', both(replaceCard, editAmount), replaceNext, { savings: 10, 'old-card': -11 }],
    ['an account archived after it took over', both(replaceCard, archive), editAmount, { savings: 10, 'old-card': -1 }],
    [
        'a payment added to an account that took over and was archived',
        both(replaceCard, archive),
        payLater,
        { savings: 10, 'old-card': -1 }
    ],
    ['an archived account without a replacement', archive, editAmount, { card: -3, savings: 10, 'old-card': -1 }],
    ['a comment on a deleted account', deleteCard, describePayment, { card: -3, savings: 10, 'old-card': -1 }],
    ['a payment added to a deleted account', deleteCard, payLater, { card: -3, savings: 10, 'old-card': -1 }],
    [
        'a new amount after the account that took over was deleted',
        both(replaceCard, deleteCard),
        editAmount,
        { savings: 10, 'old-card': -1 }
    ],
    ['the account that took over deleted elsewhere', replaceCard, device => device.deleteAccount('card'), { savings: 10, 'old-card': -1 }],
    ['a payment moved off a deleted account', deleteCard, moveToSavings, { card: -3, savings: 0, 'old-card': -1 }]
];

const ACCOUNTS = ['old-card', 'card', 'new-card', 'savings'];
const PAYMENT_LINES = `SELECT concat_ws(' ', t.type, t.exchange_rate, 'from', sender.sync_id, 'to', receiver.sync_id, 'line', a.sync_id, e.amount / 1000000,
        e.category_id, e.category_source) AS value
    FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN accounts a ON a.id = e.account_id
    LEFT JOIN accounts sender ON sender.id = t.from_account_id LEFT JOIN accounts receiver ON receiver.id = t.to_account_id
    WHERE t.external_id = 'spent' AND t.deleted_at IS NULL`;
const openPhones = Effect.fnUntraced(function* (shared: readonly string[] = ACCOUNTS, hasPartner = true) {
    const devices = yield* openOwnDevices(['a1', 'a2', 'a3', 'b1']);
    const [phone, tablet, later, partner] = devices;
    const family = makeFamilyZone('a');

    yield* phone.seed.accountPair();
    yield* Effect.forEach(ACCOUNTS, account => phone.openAccount(account));
    yield* phone.run("DELETE FROM accounts WHERE external_id IN ('mono-from', 'mono-to')");
    yield* pay(phone, 'old-card', 'oldest', -1, -2 * DAY);
    yield* pay(phone, 'card', 'older', -3, -DAY);
    yield* pay(phone, 'new-card', 'spent', -10, 0);
    yield* pay(phone, 'savings', 'received', 10, 5);
    yield* Effect.forEach(devices, device => device.setFamily(family));
    yield* phone.join(family);
    yield* hasPartner ? partner.join(family) : Effect.void;
    yield* Effect.forEach(shared, account => phone.share(account));
    yield* settleOwnDevices([phone, tablet, partner]);

    return { phone, tablet, later, partner };
});

const makeEdits = (edits: readonly (readonly [OwnDevice, Edit])[], isInOrder: boolean) =>
    Effect.forEach(isInOrder ? edits : edits.toReversed(), ([device, edit]) =>
        Effect.all([edit(device), device.provide(device.own.absorb()), TestClock.adjust(5000)])
    );

const deliverOneByOne = (devices: readonly OwnDevice[]) =>
    Effect.gen(function* () {
        for (let step = 0; step < 12; step += 1) {
            for (const device of devices) {
                yield* device.fetchOwn(1);
                yield* device.publish(1, true);
            }
        }
    });

const expectMoney = (devices: readonly OwnDevice[], expected: Readonly<Record<string, number>>) =>
    Effect.gen(function* () {
        expect(yield* settleOwnDevices(devices)).toBeLessThan(11);
        expect(yield* Effect.forEach(devices, ({ database }) => readMoney(database))).toEqual(devices.map(() => expected));
        expect(yield* Effect.forEach(devices, ({ state }) => Effect.map(state, ({ pending, hollow }) => pending + hollow))).toEqual(
            devices.map(() => 0)
        );
        yield* Effect.forEach(devices, ({ matchesLedger }) => matchesLedger);
    });

for (const [name, onPhone, onTablet, expected] of cases) {
    for (const isTabletLast of [true, false]) {
        for (const isSlow of [false, true]) {
            it.effect(`${name}, ${isTabletLast ? 'made last' : 'made first'}, ${isSlow ? 'record by record' : 'at once'}`, () =>
                Effect.gen(function* () {
                    const { phone, tablet, later, partner } = yield* openPhones();

                    yield* makeEdits(
                        [
                            [phone, onPhone],
                            [tablet, onTablet]
                        ],
                        isTabletLast
                    );
                    yield* isSlow ? deliverOneByOne([tablet, phone]) : Effect.void;
                    yield* expectMoney([phone, tablet, partner, later], expected);
                })
            );
        }
    }
}

const share =
    (account: string): Edit =>
    device =>
        device.share(account);
const readWords = ({ categories, column }: OwnDevice) =>
    Effect.all([categories('spent'), column<string>("SELECT comment AS value FROM transactions WHERE external_id = 'spent'")]);

const sharingCases: readonly (readonly [
    string,
    readonly string[],
    Edit,
    Edit,
    Readonly<Record<string, number>>,
    Readonly<Record<string, number>>
])[] = [
    [
        'a comment and a category',
        ACCOUNTS,
        replaceCard,
        describePayment,
        { card: -13, savings: 10, 'old-card': -1 },
        { card: -13, savings: 10, 'old-card': -1 }
    ],
    [
        'a comment and a category while the new account is shared',
        [],
        both(replaceCard, share('card')),
        describePayment,
        { card: -13, savings: 10, 'old-card': -1 },
        { card: -13 }
    ],
    [
        'a merge on both phones while its other account is shared',
        ['savings', 'card'],
        both(merge, share('new-card')),
        both(merge, replace('savings', 'card')),
        { card: 7, 'new-card': -10, 'old-card': -1 },
        { card: 7, 'new-card': -10 }
    ],
    [
        'a merge on both phones that share the same account',
        [],
        both(merge, share('savings')),
        both(both(merge, replaceCard), share('savings')),
        { card: -13, savings: 10, 'old-card': -1 },
        { savings: 10 }
    ]
];

for (const [name, shared, onPhone, onTablet, own, seen] of sharingCases) {
    for (const isTabletLast of [true, false]) {
        for (const isSlow of [false, true]) {
            for (const hasPartner of [true, false]) {
                it.effect(
                    `${name}, ${isTabletLast ? 'made last' : 'made first'}, ${isSlow ? 'record by record' : 'at once'}, ${hasPartner ? 'with' : 'without'} a member`,
                    () =>
                        Effect.gen(function* () {
                            const { phone, tablet, later, partner } = yield* openPhones(shared, hasPartner);

                            yield* makeEdits(
                                [
                                    [phone, onPhone],
                                    [tablet, onTablet]
                                ],
                                isTabletLast
                            );
                            yield* isSlow ? deliverOneByOne([tablet, phone]) : Effect.void;
                            yield* expectMoney([phone, tablet, later], own);
                            yield* hasPartner ? settleOwnDevices([phone, tablet, partner]) : Effect.void;
                            expect(yield* readMoney(partner.database)).toEqual(hasPartner ? seen : {});

                            if (onTablet === describePayment) {
                                expect(yield* Effect.forEach([phone, tablet, later], readWords)).toEqual(
                                    Array.from({ length: 3 }, () => [['Groceries USER'], ['lunch']])
                                );
                            }
                        })
                );
            }
        }
    }
}

it.effect('a payment that arrives on an archived account returns when the account is restored', () =>
    Effect.gen(function* () {
        const { phone, tablet, later, partner } = yield* openPhones();
        const devices = [phone, tablet, later, partner];

        yield* payLater(tablet);
        yield* tablet.provide(tablet.own.absorb());
        yield* TestClock.adjust(5000);
        yield* both(replaceCard, archive)(phone);
        yield* expectMoney(devices, { savings: 10, 'old-card': -1 });
        yield* tablet.restore('new-card');
        yield* expectMoney(devices, { card: -18, savings: 10, 'old-card': -1 });
    })
);

for (const [name, onPhone, onTablet] of [
    ['archiving an account under a shared one keeps its private payments private', archive, () => Effect.void],
    ['a payment added to a deleted account under a shared one goes away', deleteCard, payLater]
] as const) {
    it.effect(name, () =>
        Effect.gen(function* () {
            const { phone, tablet, partner } = yield* openPhones();

            yield* phone.share('new-card', false);
            yield* phone.run("UPDATE accounts SET parent_id = (SELECT id FROM accounts WHERE sync_id = 'card') WHERE sync_id = 'new-card'");
            yield* settleOwnDevices([phone, tablet, partner]);
            yield* onPhone(phone);
            yield* onTablet(tablet);
            yield* expectMoney([phone, tablet, partner], { card: -3, savings: 10, 'old-card': -1 });
        })
    );
}

for (const [name, onTablet, amount] of [
    ['archived', archive, -10],
    ['deleted', deleteCard, -10],
    ['archived after a split', both(split, archive), -10],
    ['archived after a new amount', both(editAmount, archive), -7]
] as const) {
    it.effect(`an account that was ${name} offline is whole again when another phone restores it later`, () =>
        Effect.gen(function* () {
            const { phone, tablet, later, partner } = yield* openPhones();

            yield* makeEdits(
                [
                    [tablet, onTablet],
                    [phone, archive]
                ],
                true
            );
            yield* phone.publish(Number.MAX_SAFE_INTEGER, true);
            yield* TestClock.adjust(5000);
            yield* phone.restore('new-card');
            yield* phone.publish(Number.MAX_SAFE_INTEGER, true);
            yield* expectMoney([phone, tablet, partner, later], { card: -3, 'new-card': amount, savings: 10, 'old-card': -1 });
        })
    );
}

it.effect('a payment sent to an archived account goes away when the account was deleted meanwhile', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner } = yield* openPhones();
        const devices = [phone, tablet, partner];

        yield* payLater(tablet);
        yield* archive(phone);
        yield* phone.publish(Number.MAX_SAFE_INTEGER, true);
        yield* tablet.fetchOwn();
        yield* tablet.publish(Number.MAX_SAFE_INTEGER, true);
        yield* deleteCard(phone);
        yield* expectMoney(devices, { card: -3, savings: 10, 'old-card': -1 });
    })
);

it.effect('a debt is open again on every phone when the account of its repayment was deleted', () =>
    Effect.gen(function* () {
        const { phone, tablet, later } = yield* openPhones();
        const devices = [phone, tablet, later];
        const debt = yield* phone.seed.account({ title: 'debt', type: AccountTypeEnum.DEBT, targetBalance: convertToMicroUnits(50) });

        yield* phone.run('UPDATE accounts SET external_id = title WHERE id = ?', debt.id);
        yield* phone.run(
            `INSERT INTO debt_events (debt_account_id, direction, source, amount, sync_id, sync_zone) VALUES (?, 'OPEN', 'OPENING', 50000000, 'opening', 'personal')`,
            debt.id
        );
        yield* phone.refresh;
        yield* settleOwnDevices(devices);
        yield* deleteCard(phone);
        yield* pay(tablet, 'new-card', 'repaid', 5, 60);

        const debtAccountId = yield* tablet.accountId('debt');
        const [transactionId] = yield* tablet.column<number>("SELECT id AS value FROM transactions WHERE external_id = 'repaid'");

        yield* tablet.onServices(
            Effect.flatMap(TransactionDebtSettlementService, service => service.attach({ transactionId, debtAccountId }))
        );
        expect(yield* settleOwnDevices(devices)).toBeLessThan(11);
        expect(
            yield* Effect.forEach(devices, ({ column }) =>
                column<number>(
                    "SELECT amount AS value FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id WHERE a.title = 'debt'"
                )
            )
        ).toEqual(devices.map(() => [convertToMicroUnits(50)]));
        yield* Effect.forEach(devices, ({ matchesLedger }) => matchesLedger);
    })
);

it.effect('a duplicate that an older version removed stays removed when its account is replaced', () =>
    Effect.gen(function* () {
        const { phone, tablet, later, partner } = yield* openPhones();

        yield* payLater(phone);
        yield* removeDuplicate(phone);
        yield* settleOwnDevices([phone, tablet, partner]);
        yield* replaceCard(phone);
        yield* expectMoney([phone, tablet, partner, later], { card: -8, savings: 10, 'old-card': -1 });
        yield* Effect.forEach([phone, tablet, later], ({ expectCount }) =>
            expectCount("transactions WHERE external_id = 'spent' AND deleted_at IS NULL", 0)
        );
    })
);

const openTransfer = Effect.gen(function* () {
    const phones = yield* openPhones();

    yield* transfer(phones.phone);
    yield* settleOwnDevices([phones.phone, phones.tablet, phones.partner]);

    return phones;
});

for (const [role, account, readLine, readBalances] of [
    [
        'sender',
        'new-card',
        (amount: number) => `INCOME 1.0 from to savings line savings ${amount} USER`,
        (amount: number) => ({ card: -3, savings: 10 + amount, 'old-card': -1 })
    ],
    [
        'receiver',
        'savings',
        (amount: number) => `EXPENSE 1.0 from new-card to line new-card ${amount} USER`,
        (amount: number) => ({ card: -3, 'new-card': -amount, 'old-card': -1 })
    ]
] as const) {
    for (const isTabletLast of [true, false]) {
        for (const isSlow of [false, true]) {
            for (const isPhoneFirst of [true, false]) {
                it.effect(
                    `the ${role} of a transfer marked as external, a new amount ${isTabletLast ? 'made last' : 'made first'}, ${isSlow ? 'record by record' : 'at once'}, ${isPhoneFirst ? 'phone' : 'tablet'} first`,
                    () =>
                        Effect.gen(function* () {
                            const { phone, tablet, later, partner } = yield* openTransfer;
                            const devices = isPhoneFirst ? [phone, tablet] : [tablet, phone];
                            const amount = isTabletLast ? 7 : 10;

                            yield* makeEdits(
                                [
                                    [phone, device => device.external(account)],
                                    [tablet, editAmount]
                                ],
                                isTabletLast
                            );
                            yield* isSlow ? deliverOneByOne(devices) : Effect.void;
                            yield* expectMoney([...devices, partner, later], readBalances(amount));
                            expect(phone.zone.records.get(yield* syncIdOf(phone, 'spent'))?.record.doc['CORE']?.[0]['type']).toBe(
                                isTabletLast ? 'TRANSFER' : readLine(amount).split(' ')[0]
                            );
                            expect(yield* Effect.forEach([...devices, later], ({ column }) => column(PAYMENT_LINES))).toEqual(
                                Array.from({ length: 3 }, () => [readLine(amount)])
                            );
                        })
                );
            }
        }
    }
}

it.effect('a new amount of a transfer holds when the other phone did not change its accounts', () =>
    Effect.gen(function* () {
        const { phone, tablet, later, partner } = yield* openTransfer;

        yield* makeEdits(
            [
                [tablet, editAmount],
                [phone, device => device.comment('spent')]
            ],
            true
        );
        yield* expectMoney([phone, tablet, partner, later], { card: -3, 'new-card': -7, savings: 17, 'old-card': -1 });
    })
);

it.effect('a transfer that an older version left on an external account leaves it with the next change on every phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, later, partner } = yield* openTransfer;

        yield* makeEdits(
            [
                [phone, device => device.external('new-card')],
                [tablet, editAmount]
            ],
            true
        );
        yield* settleOwnDevices([phone, tablet, partner]);
        yield* phone.run(
            `UPDATE transactions SET type = 'TRANSFER', from_account_id = (SELECT id FROM accounts WHERE sync_id = 'new-card') WHERE external_id = 'spent'`
        );
        yield* phone.edit(`INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
            SELECT 'old-line', 'personal', 'CREDIT', from_account_id, id, 7000000, 1 FROM transactions WHERE external_id = 'spent'`);
        yield* phone.comment('spent');
        yield* expectMoney([phone, tablet, partner, later], { card: -3, savings: 17, 'old-card': -1 });
        yield* phone.expectCount(`transactions WHERE external_id = 'spent' AND type = 'INCOME' AND comment = 'lunch'`, 1);
    })
);
