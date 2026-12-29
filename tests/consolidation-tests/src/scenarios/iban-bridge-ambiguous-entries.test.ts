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
import { testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

type AccountRole = 'bridge' | 'origin' | 'source' | 'target';
type EntryCase = readonly [amount: number, counterparty: AccountRole | null];

interface LegCase {
    readonly type: TransactionTypeEnum.EXPENSE | TransactionTypeEnum.INCOME;
    readonly account: AccountRole;
    readonly entries: readonly EntryCase[];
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
const UNAMBIGUOUS_CASES = [
    {
        name: 'a chain whose other source entry names no account',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER,
        legs: [sourceExpense([20, 'target'], [7, null]), ...BRIDGE_LEGS, targetIncome([20, null])]
    },
    {
        name: 'a bridge pair whose entries repeat the same outcome',
        type: TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER,
        legs: [bridgeIncome([20, 'source'], [20, 'source']), bridgeExpense([20, 'target'], [20, 'target'])]
    }
];
const VARIANTS = [
    { isScoped: true, isReversed: false },
    { isScoped: true, isReversed: true },
    { isScoped: false, isReversed: false },
    { isScoped: false, isReversed: true }
];

const withVariants = <Case>(cases: readonly Case[]) => cases.flatMap(each => VARIANTS.map(variant => ({ ...each, ...variant })));

const seedLedger = Effect.fnUntraced(function* ({ bookedAmount, hasSharedIban, legs }: LedgerCase, isReversed: boolean) {
    const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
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

    const transactionIds = yield* Effect.forEach(legs, ({ account, entries, type }, index) =>
        Effect.gen(function* () {
            const [first, ...rest] = (isReversed ? entries.toReversed() : entries).map(([amount, counterparty]) => ({
                accountId: accounts[account].id,
                amount: amount * PRECISION,
                mccCategoryId,
                toIban: isDefined(counterparty) ? accounts[counterparty].iban : null
            }));
            const transaction = { externalId: `ambiguous-${index}`, operatedAt: new Date(OPERATED_AT.getTime() + index * 5_000) };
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

    return { accountIds: Object.values(accounts).map(({ id }) => id), accounts, transactionIds };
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
        ({ isReversed, isScoped, legs, type }) =>
            Effect.gen(function* () {
                const { accounts, transactionIds } = yield* seedLedger({ legs }, isReversed);

                expect(yield* consolidate(transactionIds, isScoped)).toEqual({ found: 1, consolidated: 1 });

                const canonicalId = yield* fetchSingleCanonicalId(type);

                expect((yield* fetchLedgerEntry(canonicalId, accounts.source.id)).amount).toBe(20 * PRECISION);
                expect((yield* fetchLedgerEntry(canonicalId, accounts.target.id)).amount).toBe(20 * PRECISION);
            })
    );
});
