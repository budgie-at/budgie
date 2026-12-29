import {
    PRECISION,
    TransactionConsolidationTypeEnum,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import {
    expectSourceStateRestored,
    fetchLedgerBalances,
    fetchLedgerEntry,
    fetchSingleCanonicalId,
    snapshotSourceState
} from '../harness/consolidation-revert-audit';
import { IBAN_BRIDGE_TRANSFER_MCC } from '../harness/iban-bridge-topology';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

type AccountRole = 'bridge' | 'origin' | 'source' | 'target';
type EntryCase = readonly [amount: number, counterparty: AccountRole | null];

interface LegCase {
    readonly type: TransactionTypeEnum.EXPENSE | TransactionTypeEnum.INCOME;
    readonly account: AccountRole;
    readonly entries: readonly EntryCase[];
    readonly position?: number;
}

interface LedgerCase {
    readonly legs: readonly LegCase[];
    readonly hasSharedIban?: boolean;
    readonly bookedAmount?: number;
}

const { EXPENSE, INCOME } = TransactionTypeEnum;
const OPERATED_AT = new Date('2026-05-20T18:38:00');
const DAY_MS = 86_400_000;

const sourceExpense = (...entries: readonly EntryCase[]): LegCase => ({ type: EXPENSE, account: 'source', entries });
const bridgeIncome = (...entries: readonly EntryCase[]): LegCase => ({ type: INCOME, account: 'bridge', entries });
const bridgeExpense = (...entries: readonly EntryCase[]): LegCase => ({ type: EXPENSE, account: 'bridge', entries });
const targetIncome = (...entries: readonly EntryCase[]): LegCase => ({ type: INCOME, account: 'target', entries });

const BRIDGE_LEGS = [bridgeIncome([20, 'source']), bridgeExpense([20, 'target'])];
const AMBIGUOUS_CASES: readonly (LedgerCase & { readonly name: string })[] = [
    {
        name: 'a bridge pair matching at two amounts',
        legs: [bridgeIncome([20, 'source'], [10, 'source']), bridgeExpense([20, 'target'], [10, 'target'])]
    },
    {
        name: 'a bridge pair matching in both directions',
        legs: [bridgeIncome([20, 'source'], [20, 'target']), bridgeExpense([20, 'target'], [20, 'source'])]
    },
    {
        name: 'a chain whose source matches at two amounts',
        legs: [sourceExpense([20.05, 'target'], [20, 'target']), ...BRIDGE_LEGS, targetIncome([20, null])]
    },
    {
        name: 'a chain whose source amounts both differ from the bridge',
        legs: [sourceExpense([20.05, 'target'], [19.95, 'target']), ...BRIDGE_LEGS, targetIncome([20, null])]
    },
    {
        name: 'a bridge pair whose sender shares an IBAN with another account',
        hasSharedIban: true,
        legs: BRIDGE_LEGS
    },
    {
        name: 'a bridge pair matching at two amounts, one of them booked already',
        bookedAmount: 20,
        legs: [bridgeIncome([20, 'source'], [10, 'source']), bridgeExpense([20, 'target'], [10, 'target'])]
    }
];
const OVERLAPPING_LEGS: readonly LegCase[] = [
    targetIncome([20, null]),
    { type: EXPENSE, account: 'origin', entries: [[20, 'target']] },
    { type: INCOME, account: 'source', entries: [[20, 'origin']] },
    bridgeIncome([20, 'source']),
    sourceExpense([20.05, 'target'], [20, 'target']),
    bridgeExpense([20, 'target']),
    targetIncome([20, null])
];
const AMBIGUOUS_CHAIN_START = 3;
const TIED_BRIDGE_LEGS = [bridgeIncome([20, 'source'], [10, 'source']), bridgeExpense([20, 'target'], [10, 'target'])];
const TIED_CHAIN_LEGS = [sourceExpense([20, 'target'], [10, 'target']), ...TIED_BRIDGE_LEGS, targetIncome([20, null], [10, null])];
const RIVAL_CASES = [
    { name: 'a tied pair', legs: TIED_BRIDGE_LEGS },
    { name: 'a tied chain', legs: TIED_CHAIN_LEGS }
].flatMap(({ legs, name }) =>
    legs.flatMap(contested => {
        const rival = { ...contested, entries: contested.entries.slice(0, 1), position: legs.length - 1 };
        const tied = [...legs.filter(leg => leg !== contested), { ...contested, position: legs.length }];
        const rivalName = `${name} with a closer ${contested.account} ${contested.type}`;

        return [
            { name: `${rivalName} last`, arrivals: [tied, [rival]] },
            { name: `${rivalName} first`, arrivals: [[rival], tied] },
            { name: `${rivalName} together`, arrivals: [[...tied, rival]] }
        ];
    })
);
const UNAMBIGUOUS_CASES: readonly (LedgerCase & {
    readonly name: string;
    readonly sender?: AccountRole;
    readonly type: TransactionConsolidationTypeEnum;
})[] = [
    {
        name: 'a chain whose other source entry names no account',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER,
        legs: [sourceExpense([20, 'target'], [7, null]), ...BRIDGE_LEGS, targetIncome([20, null])]
    },
    {
        name: 'a bridge pair whose entries repeat the same outcome',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER,
        legs: [bridgeIncome([20, 'source'], [20, 'source']), bridgeExpense([20, 'target'], [20, 'target'])]
    },
    {
        name: 'the closest bridge pair when the sender of a farther income shares an IBAN',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER,
        hasSharedIban: true,
        sender: 'origin',
        legs: [bridgeIncome([20, 'origin']), bridgeExpense([20, 'target']), { ...bridgeIncome([20, 'source']), position: 3 }]
    },
    {
        name: 'the closest bridge pair when a farther income names two senders',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER,
        legs: [...BRIDGE_LEGS, { ...bridgeIncome([20, 'source'], [20, 'origin']), position: 3 }]
    },
    {
        name: 'the closest bridge pair when a farther expense names two receivers',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER,
        legs: [
            bridgeExpense([20, 'target']),
            bridgeIncome([20, 'source']),
            { ...bridgeExpense([20, 'target'], [20, 'origin']), position: 3 }
        ]
    },
    {
        name: 'the closest chain when a farther source matches at two amounts',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER,
        legs: [
            targetIncome([20, null]),
            ...BRIDGE_LEGS,
            sourceExpense([20, 'target']),
            { ...sourceExpense([20.05, 'target'], [20, 'target']), position: 5 }
        ]
    }
];
const VARIANTS = [
    { isScoped: true, isReversed: false },
    { isScoped: true, isReversed: true },
    { isScoped: false, isReversed: false },
    { isScoped: false, isReversed: true }
];

const withVariants = <Case>(cases: readonly Case[]) => cases.flatMap(each => VARIANTS.map(variant => ({ ...each, ...variant })));

const seedAccounts = Effect.fnUntraced(function* ({ bookedAmount, hasSharedIban }: Omit<LedgerCase, 'legs'>) {
    const accounts = {
        origin: yield* testSeedService.bankSyncAccount('Ambiguous origin', null, 'UA-AMBIGUOUS-ORIGIN'),
        source: yield* testSeedService.bankSyncAccount('Ambiguous source', null, 'UA-AMBIGUOUS-SOURCE'),
        bridge: yield* testSeedService.bankSyncAccount('Ambiguous bridge', null, 'UA-AMBIGUOUS-BRIDGE'),
        target: yield* testSeedService.bankSyncAccount('Ambiguous target', null, 'UA-AMBIGUOUS-TARGET')
    };

    if (hasSharedIban === true) {
        yield* testSeedService.bankSyncAccount('Ambiguous twin', null, accounts.source.iban);
    }

    if (isDefined(bookedAmount)) {
        yield* testSeedService.directTransfer({
            exchangeRate: 1,
            operatedAt: OPERATED_AT,
            sourceAccountId: accounts.source.id,
            sourceAmount: bookedAmount * PRECISION,
            sourceEntryExchangeRate: 1,
            targetAccountId: accounts.target.id,
            targetAmount: bookedAmount * PRECISION,
            toIban: null
        });
    }

    return accounts;
});

const seedLegs = Effect.fnUntraced(function* (
    accounts: Effect.Success<ReturnType<typeof seedAccounts>>,
    legs: readonly LegCase[],
    isReversed: boolean
) {
    const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;

    return yield* Effect.forEach(legs, ({ account, entries, type, position }, index) =>
        Effect.gen(function* () {
            const [first, ...rest] = (isReversed ? entries.toReversed() : entries).map(([amount, counterparty]) => ({
                accountId: accounts[account].id,
                amount: amount * PRECISION,
                mccCategoryId,
                toIban: isDefined(counterparty) ? accounts[counterparty].iban : null
            }));
            const order = position ?? index;
            const transaction = { externalId: `ambiguous-${order}`, operatedAt: new Date(OPERATED_AT.getTime() + order * 5_000) };
            const { id } = yield* type === EXPENSE
                ? testSeedService.bankPairExpense(transaction, first)
                : testSeedService.bankPairIncome(transaction, first);

            yield* Effect.forEach(rest, entry =>
                testDb.insert(TransactionEntryEntityTable).values({
                    ...entry,
                    transactionId: id,
                    type: type === EXPENSE ? TransactionEntryTypeEnum.CREDIT : TransactionEntryTypeEnum.DEBIT
                })
            );

            return id;
        })
    );
});

const seedLedger = Effect.fnUntraced(function* ({ legs, ...ledger }: LedgerCase, isReversed: boolean) {
    const accounts = yield* seedAccounts(ledger);

    return {
        accountIds: Object.values(accounts).map(({ id }) => id),
        accounts,
        transactionIds: yield* seedLegs(accounts, legs, isReversed)
    };
});

const consolidate = (transactionIds: number[], isScoped: boolean) =>
    runConsolidation(
        isScoped
            ? {
                  operatedAtFrom: new Date(OPERATED_AT.getTime() - DAY_MS),
                  operatedAtTo: new Date(OPERATED_AT.getTime() + DAY_MS),
                  transactionIds
              }
            : null
    );

layer(TestLayer)('consolidation/iban-bridge-ambiguous-entries', it => {
    it.effect.each(withVariants(AMBIGUOUS_CASES))(
        'leaves $name for the user, scoped $isScoped, reversed $isReversed',
        ({ isReversed, isScoped, ...ledger }) =>
            Effect.gen(function* () {
                const { accountIds, transactionIds } = yield* seedLedger(ledger, isReversed);
                const sources = yield* snapshotSourceState(transactionIds);
                const balances = yield* fetchLedgerBalances(accountIds);

                expect(yield* consolidate(transactionIds, isScoped)).toEqual({ found: 0, consolidated: 0 });
                yield* expectSourceStateRestored(sources);
                expect(yield* fetchLedgerBalances(accountIds)).toEqual(balances);
            })
    );

    it.effect.each(withVariants(RIVAL_CASES))(
        'leaves $name for the user, scoped $isScoped, reversed $isReversed',
        ({ arrivals, isReversed, isScoped }) =>
            Effect.gen(function* () {
                const accounts = yield* seedAccounts({});
                const accountIds = Object.values(accounts).map(({ id }) => id);
                const transactionIds: number[] = [];

                for (const legs of arrivals) {
                    const arrivedIds = yield* seedLegs(accounts, legs, isReversed);
                    transactionIds.push(...arrivedIds);
                    yield* rebuildStoredBalances;
                    const sources = yield* snapshotSourceState(transactionIds);
                    const balances = yield* fetchLedgerBalances(accountIds);

                    expect(yield* consolidate(arrivedIds, isScoped)).toEqual({ found: 0, consolidated: 0 });
                    yield* expectSourceStateRestored(sources);
                    expect(yield* fetchLedgerBalances(accountIds)).toEqual(balances);
                }
            })
    );

    it.effect.each([
        { name: 'every payment', scopedLegs: OVERLAPPING_LEGS.length },
        { name: 'the other chain only', scopedLegs: 1 },
        { name: 'nothing', scopedLegs: 0 }
    ])('keeps the payments of an ambiguous chain out of another chain, scoped to $name', ({ scopedLegs }) =>
        Effect.gen(function* () {
            const { accountIds, transactionIds } = yield* seedLedger({ legs: OVERLAPPING_LEGS }, false);
            const sources = yield* snapshotSourceState(transactionIds.slice(AMBIGUOUS_CHAIN_START));
            const balances = yield* fetchLedgerBalances(accountIds);

            yield* consolidate(transactionIds.slice(0, scopedLegs), scopedLegs > 0);
            yield* expectSourceStateRestored(sources);
            expect(yield* fetchLedgerBalances(accountIds)).toEqual(balances);
        })
    );

    it.effect.each(withVariants(UNAMBIGUOUS_CASES))(
        'still merges $name, scoped $isScoped, reversed $isReversed',
        ({ isReversed, isScoped, sender = 'source', type, ...ledger }) =>
            Effect.gen(function* () {
                const { accounts, transactionIds } = yield* seedLedger(ledger, isReversed);

                expect(yield* consolidate(transactionIds, isScoped)).toEqual({ found: 1, consolidated: 1 });

                const canonicalId = yield* fetchSingleCanonicalId(type);

                expect((yield* fetchLedgerEntry(canonicalId, accounts[sender].id)).amount).toBe(20 * PRECISION);
                expect((yield* fetchLedgerEntry(canonicalId, accounts.target.id)).amount).toBe(20 * PRECISION);
            })
    );
});
