import { makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, ExternalSourceEnum, PRECISION, TransactionReceiptRepository, TransactionUpdatedByEnum } from '@budgie/contracts';
import { describe, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    OPERATED_AT,
    P2P_OPERATED_AT,
    P2P_USDT_AMOUNT,
    queryRows,
    seedBankPair,
    seedP2pFiatTransferFixture,
    TestLayer
} from '../../harness';
import {
    captureMerged,
    incomeMergedOnTablet,
    incomeOnTablet,
    mergedOnBoth,
    ORDERS,
    PAIRED,
    refund,
    REFUNDED,
    refundMerged,
    refundsOf,
    runCase,
    SEPARATE,
    separate,
    startWith
} from '../../harness/cloud/merge-devices';
import { AMOUNT, HOLLOW } from '../../harness/cloud/merge-edits';

import type { MergeCaseInterface } from '../../harness/cloud/merge-devices';

const HOUR = 3_600;
const MONTH = 30 * 24 * HOUR;
const REFUND_SEPARATE = separate([-60 * AMOUNT]);
const CAPTURE_SEPARATE = separate([-2 * AMOUNT]);
const ON_OTHER_EXPENSE = { links: ['rf-refund-0 > other-expense'], merges: ['REFUND'] };
const AUTO_PAIR_DISABLED = 'transactions WHERE refund_auto_pair_disabled = 1';

const twoTransfers = startWith(device =>
    [0, 1].flatMap(index => [
        device.bank(`out-${index}`, { mcc: '4829', seconds: index * MONTH }),
        device.bank(`income-${index}`, { mcc: '4829', seconds: index * MONTH + 1 })
    ])
);

const identicalTransfers = startWith(device => [
    device.bank('out-1', { mcc: '4829' }),
    device.bank('income-1', { mcc: '4829', seconds: 1 }),
    device.bank('income-2', { mcc: '4829', seconds: 2 }),
    device.bank('out-2', { mcc: '4829', seconds: 3 })
]);

const twoTransfersOneIncome = startWith(device => [
    ...[0, 180].map(seconds =>
        Effect.andThen(
            device.bank(`transfer-${seconds}`, { mcc: '4829', seconds: 6 * MONTH + seconds }),
            device.convertExpense(`transfer-${seconds}`)
        )
    ),
    device.bank('income-1', { mcc: '4829', seconds: 6 * MONTH + 60 })
]);

const EDIT_CLOSEST = `UPDATE transactions SET updated_by = '${TransactionUpdatedByEnum.USER}' WHERE external_id = 'transfer-0'`;

const savedOwnIncome = startWith(device => [
    device.openAccount('wallet'),
    device.bank('income-own', { mcc: '4829', seconds: 6 * MONTH }),
    device.convertIncomeAndSaveInForm('income-own', 'wallet'),
    device.bank('transfer-180', { mcc: '4829', seconds: 6 * MONTH + 180 }),
    device.convertExpense('transfer-180'),
    device.bank('income-1', { mcc: '4829', seconds: 6 * MONTH + 60 })
]);

const REMOVED_INCOMES = `transactions WHERE import_fingerprint LIKE 'USER_REMOVED_INCOME:%'`;

const transferWithOwnIncome = startWith(device => [
    device.openAccount('other-account'),
    device.bank('transfer-0', { mcc: '4829', seconds: 6 * MONTH }),
    device.convertExpense('transfer-0'),
    device.bank('income-own', { mcc: '4829', seconds: 6 * MONTH })
]);

const refundOnOtherAccount = startWith(device => [
    device.bank('rf-expense', { amount: 50 * AMOUNT }),
    device.bank('income', { seconds: HOUR, amount: 50 * AMOUNT }),
    device.run(`UPDATE transactions SET external_id = 'rf-refund-0' WHERE external_id = 'income'`),
    device.bank('other-expense', { seconds: -MONTH, amount: 60 * AMOUNT })
]);

const twoCaptures = mergedOnBoth(
    startWith(device =>
        [0, 1].flatMap(index => [device.bank(`bank-${index}`, { seconds: index * 2 * HOUR }), device.capture(index * 2 * HOUR + 60)])
    )
);

const captureOnEachDevice = mergedOnBoth(
    startWith(device => [device.bank('bank-0')]).pipe(
        Effect.tap(({ phone, tablet }) => Effect.andThen(phone.capture(60), tablet.capture(120)))
    )
);

const mergeSharedWithPhone = incomeMergedOnTablet.pipe(Effect.tap(({ phone }) => phone.sync()));

const refundMovedOnPhone = refund.pipe(
    Effect.tap(({ phone, tablet }) => Effect.all([phone.merge, phone.undo, phone.mergeRefund('other-expense'), phone.push, tablet.merge]))
);

const handMergeUndoneOnPhone = refund.pipe(
    Effect.tap(({ phone, tablet }) => Effect.all([phone.mergeRefund('other-expense'), phone.undo, tablet.merge, tablet.push]))
);

const staleMergeEditedOnTablet = incomeMergedOnTablet.pipe(
    Effect.tap(({ phone, tablet }) =>
        Effect.gen(function* () {
            yield* phone.pullWithout('tx-income');
            yield* phone.expectCount('sync_pending', 1);
            yield* tablet.undo;
            yield* tablet.editAmount('tx-expense', 2 * AMOUNT);
            yield* tablet.push;
        })
    )
);

const scanReceipt = ({ accountId, seed, database, refresh }: Effect.Success<typeof refund>['phone']) =>
    Effect.gen(function* () {
        const { id: transactionId } = yield* seed.manualExpense({
            accountId: yield* accountId(),
            amount: AMOUNT,
            operatedAt: OPERATED_AT,
            title: 'Coffee Shop',
            externalSource: ExternalSourceEnum.RECEIPT
        });
        const receipt = { transactionId, fingerprint: 'FP', receiptNumber: 'R1', merchantVatId: 'VAT', merchantLegalName: 'Cafe LLC' };

        yield* Effect.flatMap(TransactionReceiptRepository, repository => repository.insert(receipt)).pipe(
            Effect.provide(TransactionReceiptRepository.layer),
            Effect.provideService(Db, database)
        );
        yield* refresh;
    });

const cases: readonly MergeCaseInterface[] = [
    {
        name: '#2482 counts an income once when each device merges it into another transfer',
        start: twoTransfersOneIncome,
        steps: ({ phone, tablet, settled }, delivery) => [
            tablet.merge,
            phone.edit(EDIT_CLOSEST),
            phone.consolidate,
            phone.expectState({ links: ['income-1 > TRANSFER_PAIR', 'transfer-180 > TRANSFER_PAIR'] }),
            tablet.push,
            phone.sync(delivery),
            phone.push,
            tablet.sync(delivery),
            settled({ balances: [-2 * AMOUNT, 2 * AMOUNT] })
        ]
    },
    {
        name: '#2482 keeps an income separate after the user takes it out of the next transfer',
        start: twoTransfersOneIncome,
        steps: ({ phone, tablet, both, settle, settled }, delivery) => [
            phone.edit(EDIT_CLOSEST),
            phone.push,
            tablet.sync(delivery),
            phone.consolidate,
            settle,
            tablet.expectState({ links: ['income-1 > TRANSFER_PAIR', 'transfer-180 > TRANSFER_PAIR'] }),
            tablet.undo,
            settle,
            both(device => device.consolidate),
            settled(separate([-2 * AMOUNT, 3 * AMOUNT]))
        ]
    },
    {
        name: '#2482 brings back an income merged next to a converted income saved in the form, once the user separates it',
        start: savedOwnIncome,
        steps: ({ phone, tablet, both, settle, settled }) => [
            phone.consolidate,
            settle,
            tablet.expectBalances([-AMOUNT, -AMOUNT, 2 * AMOUNT]),
            tablet.undo,
            tablet.consolidate,
            tablet.expectBalances([-AMOUNT, -AMOUNT, 3 * AMOUNT]),
            settle,
            both(device => device.consolidate),
            settled(separate([-AMOUNT, -AMOUNT, 3 * AMOUNT]))
        ]
    },
    {
        name: '#2496 keeps another income after the user deleted the own income of the transfer on the other device',
        start: transferWithOwnIncome,
        steps: ({ phone, tablet, both, settle, settled }, delivery) => [
            phone.remove('income-own'),
            phone.push,
            tablet.sync(delivery),
            tablet.bank('income-other', { mcc: '4829', seconds: 6 * MONTH + 60 }),
            tablet.consolidate,
            tablet.expectBalances([-AMOUNT, 2 * AMOUNT]),
            settle,
            both(device => device.consolidate),
            settled(separate([-AMOUNT, 2 * AMOUNT])),
            both(device => device.expectCount(REMOVED_INCOMES, 1))
        ]
    },
    {
        name: '#2496 merges the income again after both devices moved it away and one of them moved it back',
        start: transferWithOwnIncome,
        steps: ({ phone, tablet, both, exchange, settled }, delivery) => [
            both(device => device.moveIncome('income-own', 'other-account')),
            phone.push,
            tablet.sync(delivery),
            exchange,
            both(device => device.expectCount(REMOVED_INCOMES, 1)),
            tablet.moveIncome('income-own', 'mono-to'),
            exchange,
            phone.moveIncome('income-own', 'other-account'),
            exchange,
            both(device => device.expectCount(REMOVED_INCOMES, 1)),
            tablet.moveIncome('income-own', 'mono-to'),
            exchange,
            both(device => device.expectCount(REMOVED_INCOMES, 0)),
            both(device => device.consolidate),
            settled({ balances: [-AMOUNT, AMOUNT], merges: ['TRANSFER_PAIR'] })
        ]
    },
    {
        name: '#2416 keeps an undone refund separate when the other device pushes its merge first',
        start: refundMerged,
        steps: ({ phone, tablet, settled }, delivery) => [phone.undo, tablet.push, phone.sync(delivery), settled(REFUND_SEPARATE)]
    },
    {
        name: '#2416 keeps an undone refund separate when the undo is pushed first',
        start: refundMerged,
        steps: ({ phone, tablet, both, settled }, delivery) => [
            phone.undo,
            phone.push,
            tablet.sync(delivery),
            tablet.push,
            phone.sync(delivery),
            both(device => device.expectCount(`${AUTO_PAIR_DISABLED} AND external_id = 'rf-refund-0'`, 1)),
            settled(REFUND_SEPARATE)
        ]
    },
    {
        name: '#2416 keeps a hand re-merge made after an undo when the other device merged on its own',
        start: refund,
        steps: ({ phone, tablet, settled }, delivery) => [
            phone.merge,
            phone.undo,
            phone.mergeRefund(),
            phone.push,
            tablet.merge,
            tablet.sync(delivery),
            settled(REFUNDED)
        ]
    },
    {
        name: '#2416 lets a peer undo beat a hand re-merge made before this device saw it',
        start: refundMerged,
        steps: ({ phone, tablet, settle, settled }, delivery) => [
            settle,
            tablet.undo,
            tablet.mergeRefund(),
            phone.undo,
            phone.push,
            tablet.sync(delivery),
            settled(REFUND_SEPARATE)
        ]
    },
    {
        name: '#2416 lets a peer undo beat a hand merge onto another expense made before this device saw it',
        start: refundMerged,
        steps: ({ phone, tablet, settle, settled }, delivery) => [
            settle,
            phone.undo,
            phone.push,
            tablet.undo,
            tablet.mergeRefund('other-expense'),
            tablet.sync(delivery),
            settled(REFUND_SEPARATE)
        ]
    },
    {
        name: '#2416 keeps a refund merged again by hand on the other device after it saw the undo',
        start: refundMerged,
        steps: ({ phone, tablet, both, settle, settled }, delivery) => [
            settle,
            phone.undo,
            phone.push,
            tablet.sync(),
            tablet.mergeRefund(),
            phone.comment('rf-expense'),
            tablet.push,
            phone.sync(delivery),
            settle,
            both(device => device.expectCount(AUTO_PAIR_DISABLED, 1)),
            settled(REFUNDED)
        ]
    },
    {
        name: '#2416 keeps the other expense a peer moved an undone refund to',
        start: refundMovedOnPhone,
        steps: ({ tablet, settled }, delivery) => [tablet.sync(delivery), settled(ON_OTHER_EXPENSE)]
    },
    {
        name: '#2416 releases a peer merge that a local undo overrides on pull',
        start: handMergeUndoneOnPhone,
        steps: ({ phone, settled }, delivery) => [phone.sync(delivery), settled(REFUND_SEPARATE)]
    },
    {
        name: '#2416 releases a peer merge when the undo is pushed before the pull',
        start: handMergeUndoneOnPhone,
        steps: ({ phone, settled }, delivery) => [phone.push, phone.sync(delivery), settled(REFUND_SEPARATE)]
    },
    {
        name: '#2416 lets an undone peer merge beat a hand merge into another expense',
        start: refund,
        steps: ({ phone, tablet, settled }, delivery) => [
            tablet.merge,
            tablet.push,
            tablet.undo,
            phone.merge,
            phone.undo,
            phone.mergeRefund('other-expense'),
            phone.push,
            tablet.push,
            phone.sync(delivery),
            tablet.sync(delivery),
            settled(REFUND_SEPARATE)
        ]
    },
    {
        name: 'keeps a refund merged again by hand after undoing two',
        start: refundsOf(50, [30, 20], ['StoreX', 'StoreX']),
        steps: ({ phone, tablet, both, settle, settled }, delivery) => [
            phone.merge,
            settle,
            both(device => device.expectState({ links: ['rf-refund-0 > rf-expense', 'rf-refund-1 > rf-expense'] })),
            phone.undo,
            phone.mergeRefund(),
            phone.push,
            tablet.sync(delivery),
            settled(REFUNDED)
        ]
    },
    {
        name: 'keeps the money of a second refund merged on the tablet while the phone undoes the first',
        start: refundsOf(50, [30, 20], ['StoreX', 'Other shop']),
        steps: ({ phone, tablet, settle, settled }, delivery) => [
            phone.merge,
            settle,
            tablet.mergeRefund('rf-expense', 'rf-refund-1'),
            phone.undo,
            phone.push,
            tablet.sync(delivery),
            settled({ balances: [-60 * AMOUNT] })
        ]
    },
    {
        name: 'keeps every device equal when the tablet merges both refunds after the phone undid one',
        start: refundsOf(100, [40, 60]),
        steps: ({ phone, tablet, settled }, delivery) => [
            phone.mergeRefund(),
            phone.undo,
            tablet.merge,
            tablet.push,
            phone.sync(delivery),
            settled({ balances: [-60 * AMOUNT] })
        ]
    },
    {
        name: 'leaves no live entry on a refund deleted after its separation',
        start: refundMerged,
        steps: ({ phone, tablet, settled }, delivery) => [
            phone.undo,
            phone.remove('rf-refund-0'),
            tablet.push,
            phone.sync(delivery),
            settled({ links: [] })
        ]
    },
    {
        name: 'leaves no live entry on a deleted refund when its expense is unmerged elsewhere',
        start: refundMerged,
        steps: ({ phone, tablet, settle, settled }, delivery) => [
            settle,
            tablet.undo,
            tablet.remove('rf-refund-0'),
            tablet.push,
            phone.sync(delivery),
            settled({ links: [] })
        ]
    },
    {
        name: '#2417 keeps a separated capture whole when the other device uploads its merge first',
        start: captureMerged,
        steps: ({ phone, tablet, both, settled }, delivery) => [
            both(device => device.expectBalances([-AMOUNT])),
            phone.undo,
            tablet.push,
            phone.sync(delivery),
            settled(CAPTURE_SEPARATE)
        ]
    },
    {
        name: 'does not double a separated capture that the user edits',
        start: captureMerged,
        steps: ({ phone, tablet, settled }, delivery) => [
            phone.undo,
            phone.run(`UPDATE transactions SET comment = 'edited capture' WHERE external_id IS NULL`),
            tablet.push,
            phone.sync(delivery),
            settled(CAPTURE_SEPARATE)
        ]
    },
    {
        name: '#2417 keeps the money when the other device merges a separated capture again',
        start: captureMerged,
        steps: ({ phone, tablet, settle, settled }, delivery) => [
            settle,
            phone.undo,
            phone.push,
            tablet.sync(),
            tablet.forgetUndo,
            tablet.merge,
            tablet.push,
            phone.sync(delivery),
            settled(CAPTURE_SEPARATE)
        ]
    },
    {
        name: 'keeps both captures when each device merged its own onto one bank expense',
        start: captureOnEachDevice,
        steps: ({ phone, tablet, both, settle, settled }, delivery) => [
            tablet.push,
            phone.sync(delivery),
            settle,
            both(device => device.expectCount('transaction_entries WHERE original_transaction_id IS NOT NULL', 2)),
            settled({ links: ['Coffee Shop > bank-0', 'Coffee Shop > bank-0'] })
        ]
    },
    {
        name: 'keeps every capture entry after crosswise undos',
        start: twoCaptures,
        steps: ({ phone, tablet, both, settle, settled }, delivery) => [
            phone.undoMergeOf('bank-0'),
            phone.undoMergeOf('bank-1'),
            phone.merge,
            phone.sync(),
            phone.push,
            tablet.undoMergeOf('bank-1'),
            phone.undoMergeOf('bank-1'),
            phone.push,
            tablet.pull(delivery),
            tablet.push,
            phone.sync({ chunkSize: 1, order: 'reverse' }),
            phone.expectCount('transaction_entries', 4),
            phone.expectCount(HOLLOW, 0),
            settle,
            both(device => device.expectCount('transaction_entries', 4)),
            settled()
        ]
    },
    ...([[], ['tx-expense']].map(commented => ({
        name: `#2419 applies a new income and the merge that absorbs it, commented here: ${commented.join(',')}`,
        start: incomeMergedOnTablet,
        steps: ({ phone, settled }, delivery) => [
            ...commented.map(externalId => phone.comment(externalId)),
            phone.sync(delivery),
            phone.expectState({ ...PAIRED, pending: 0 }),
            settled(PAIRED)
        ]
    })) satisfies readonly MergeCaseInterface[]),
    {
        name: '#2429 keeps the money when the other device separates a merge it just shared',
        start: mergeSharedWithPhone,
        steps: ({ phone, tablet, settled }, delivery) => [tablet.undo, tablet.push, phone.sync(delivery), settled(SEPARATE)]
    },
    {
        name: '#2418 keeps a re-merge from the other device',
        start: mergeSharedWithPhone,
        steps: ({ phone, tablet, settle, settled }, delivery) => [
            settle,
            tablet.undo,
            tablet.forgetUndo,
            tablet.merge,
            phone.comment('tx-expense'),
            tablet.push,
            phone.sync(delivery),
            phone.expectState({ ...PAIRED, pending: 0 }),
            settled(PAIRED)
        ]
    },
    {
        name: '#2429 keeps an amount edited after the separation while the stale merge still waits',
        start: staleMergeEditedOnTablet,
        steps: ({ phone, settled }, delivery) => [phone.sync(delivery), settled(separate([-2 * AMOUNT, AMOUNT]))]
    },
    ...((['amount', 'comment'] as const).map(kind => ({
        name: `does not wake a stale merge after the user edits its source: ${kind}`,
        start: incomeMergedOnTablet,
        steps: ({ phone, tablet, settled }, delivery) => [
            phone.pullWithout('tx-income'),
            tablet.undo,
            kind === 'amount' ? tablet.editAmount('tx-income', 2 * AMOUNT) : tablet.comment('tx-income'),
            tablet.push,
            phone.sync(delivery),
            settled(separate([-AMOUNT, kind === 'amount' ? 2 * AMOUNT : AMOUNT]))
        ]
    })) satisfies readonly MergeCaseInterface[])
];

describe('cloud-sync/concurrent merge', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        for (const testCase of cases) {
            it.effect.each(ORDERS)(`${testCase.name} %o`, delivery => runCase(testCase, delivery));
        }

        it.effect('#2430 keeps both incomes when the same transfer is undone on both devices', () =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* mergedOnBoth(twoTransfers);

                yield* tablet.undoMergeOf('out-0');
                yield* phone.undoMergeOf('out-0');
                yield* settled({ balances: [-2 * AMOUNT, 2 * AMOUNT], merges: ['TRANSFER_PAIR'] });
            })
        );

        it.effect('#2417 keeps syncing when each device undoes a different capture merge', () =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* twoCaptures;

                yield* phone.undoMergeOf('bank-1');
                yield* tablet.undoMergeOf('bank-0');
                yield* settled();
            })
        );

        it.effect('#2416 does not hand a moved refund entry back to its income when only the income record arrives', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* refundMovedOnPhone;

                yield* tablet.pullOnly('rf-refund-0');
                yield* tablet.push;
                yield* phone.sync();
                yield* phone.expectBalances([-60 * AMOUNT]);
            })
        );

        it.effect.each(ORDERS)('#2429 keeps the edited amount when the app stops before the merge deletion and resumes %o', delivery =>
            Effect.gen(function* () {
                const { phone, cloud, settled } = yield* staleMergeEditedOnTablet;
                const batches = cloud.pull('device-a', delivery);
                const stoppedAt = batches.findIndex(({ deletions }) => deletions.length > 0);

                yield* Effect.forEach(batches.slice(0, stoppedAt), phone.apply);
                yield* phone.resume;
                yield* Effect.forEach(batches, phone.apply);
                yield* settled(separate([-2 * AMOUNT, AMOUNT]));
            })
        );

        it.effect('#2417 keeps both incomes when one of two identical transfers is separated on both devices', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, settle, settled } = yield* mergedOnBoth(identicalTransfers);

                yield* tablet.undoMergeOf('income-2');
                yield* phone.push;
                yield* phone.undoMergeOf('income-2');
                yield* tablet.push;
                yield* both(device => device.merge);
                yield* phone.pull({ chunkSize: 1, order: 'reverse' });
                yield* settle;
                yield* phone.undo;
                yield* settle;
                yield* tablet.undo;
                yield* settled({ balances: [-2 * AMOUNT, 2 * AMOUNT] });
            })
        );

        it.effect('#2419 keeps the whole loop pending while a member waits for a record outside it', () =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* incomeMergedOnTablet;
                const tag = yield* tablet.seed.tag('Trip');
                const [merge] = yield* tablet.column<number>('SELECT id AS value FROM transactions WHERE consolidation_type IS NOT NULL');

                yield* tablet.seed.transactionTag(merge, tag.id);
                yield* tablet.push;
                yield* phone.pullWithout('Trip');
                yield* phone.expectState({ balances: [-AMOUNT], links: [], pending: 3 });
                yield* phone.matchesLedger;
                yield* phone.receiveAll;
                yield* phone.expectState({ ...PAIRED, pending: 0 });
                yield* settled(PAIRED);
            })
        );

        it.effect.each([false, true])('resolves a merge held by an old version of its income, resumed between: %s', isResumed =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* incomeOnTablet;

                yield* tablet.push;

                const old = yield* tablet.records('tx-income');

                yield* tablet.merge;
                yield* tablet.push;
                yield* phone.pullWithout('tx-income');
                yield* phone.deliver(...old);

                if (isResumed) {
                    yield* phone.resume;
                }

                yield* phone.receive('tx-income');
                yield* phone.expectState({ ...PAIRED, pending: 0 });
                yield* settled(PAIRED);
            })
        );

        it.effect('keeps stored balances right when a moved refund arrives before its new expense', () =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* refundOnOtherAccount;

                yield* phone.mergeRefund();
                yield* phone.undo;
                yield* phone.mergeRefund('other-expense');
                yield* phone.push;
                yield* tablet.mergeRefund();
                yield* tablet.sync({ chunkSize: 1, order: 'upload' });
                yield* settled();
            })
        );

        it.effect('leaves no empty transaction when the outer nested merge meets a duplicate receipt fingerprint', () =>
            Effect.gen(function* () {
                const { phone, tablet, both } = yield* startWith(() => []);

                yield* scanReceipt(phone);
                yield* tablet.capture(10);
                yield* scanReceipt(tablet);
                yield* tablet.merge;
                yield* tablet.bank('bank-1', { seconds: 30 });
                yield* tablet.merge;
                yield* tablet.push;
                yield* phone.pull({ order: 'reverse' });
                yield* both(device => device.expectCount(HOLLOW, 0));
            })
        );

        it.effect.each(ORDERS)('#2418 counts money once when a merge loses legs to the separation on the other device %o', delivery =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* startWith(() => [
                    Effect.gen(function* () {
                        const { bankAccount, binanceAccount } = yield* seedP2pFiatTransferFixture();

                        yield* seedBankPair.expense(
                            { externalId: 'bank-1', operatedAt: new Date(P2P_OPERATED_AT.getTime() + 60_000) },
                            { accountId: bankAccount.id, amount: 3840 * PRECISION }
                        );
                        yield* seedBankPair.income(
                            { externalId: 'binance:c2c:buy-1', operatedAt: P2P_OPERATED_AT },
                            { accountId: binanceAccount.id, amount: P2P_USDT_AMOUNT }
                        );
                    }).pipe(Effect.provide(TestLayer))
                ]);
                const rates = yield* queryRows<{
                    readonly source: string;
                    readonly base: string;
                    readonly quote: string;
                    readonly rate: number;
                }>(
                    phone.database,
                    `SELECT r.source, b.code AS base, q.code AS quote, r.rate FROM exchange_rates r
                    INNER JOIN instruments b ON b.id = r.base_instrument_id INNER JOIN instruments q ON q.id = r.quote_instrument_id`
                );

                for (const { source, base, quote, rate } of rates) {
                    yield* tablet.run(
                        `INSERT INTO exchange_rates (source, base_instrument_id, quote_instrument_id, rate)
                        SELECT ?, b.id, q.id, ? FROM instruments b, instruments q WHERE b.code = ? AND q.code = ?`,
                        source,
                        rate,
                        base,
                        quote
                    );
                }

                yield* tablet.run(`UPDATE settings SET default_instrument_id = (SELECT id FROM instruments WHERE code = 'USD')`);
                yield* phone.merge;
                yield* phone.undo;

                const [accountId] = yield* tablet.column<number>(
                    `SELECT id AS value FROM accounts WHERE external_source = '${ExternalSourceEnum.MONOBANK}'`
                );

                yield* tablet.seed.bankPairExpense(
                    { externalId: 'bank-2', operatedAt: new Date(P2P_OPERATED_AT.getTime() + 90_000) },
                    { accountId, amount: 160 * PRECISION }
                );
                yield* tablet.merge;
                yield* tablet.push;
                yield* phone.sync(delivery);
                yield* settled({ balances: [-4000 * PRECISION] });
            })
        );
    });
});
