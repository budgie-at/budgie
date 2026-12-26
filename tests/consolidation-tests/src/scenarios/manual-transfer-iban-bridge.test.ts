import {
    AccountEntityTable,
    CategorySourceEnum,
    ExternalSourceEnum,
    PRECISION,
    TransactionConsolidationTypeEnum,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { seedChainReclaimFixture } from '../harness/chain-reclaim-fixture';
import { fetchLedgerBalances } from '../harness/consolidation-revert-audit';
import {
    IBAN_BRIDGE_EUR_AMOUNT,
    IBAN_BRIDGE_OPERATED_AT,
    IBAN_BRIDGE_UAH_AMOUNT,
    IBAN_BRIDGE_UAH_TO_EUR_RATE,
    expectIbanBridgeBalances,
    parentConsolidationSource,
    seedIbanBridgeLegs,
    seedIbanBridgeSourceExpense,
    seedIbanBridgeTargetIncome,
    seedIbanBridgeTopology
} from '../harness/iban-bridge-topology';
import {
    consolidateNewRow,
    fetchVisibleTransactions,
    permute,
    readUserData,
    seedBridgeRows,
    snapshotRows,
    updateTransaction
} from '../harness/manual-transfer-bridge-fixture';
import { MINUTE } from '../harness/own-transfer-fixture';
import { expectSecondConsolidationRunStable, runConsolidation } from '../harness/run-consolidation';
import { testDb, testSeedService, TestLayer, unconsolidateById } from '../harness/test-context';

const BRIDGE_CASES = permute(['transfer', 'sourceExpense', 'bridgeLegs', 'targetIncome'] as const).flatMap(order =>
    [0, 10].flatMap(minutesOff => (['target', 'bridge'] as const).map(addressee => ({ addressee, minutesOff, order })))
);

const withoutBank = { externalId: null, externalSource: null };

layer(TestLayer)('consolidation/manual-transfer-iban-bridge', it => {
    it.effect.each(BRIDGE_CASES)(
        'counts a manual transfer typed $minutesOff minutes off once when the bank sends it over the $addressee IBAN as $order',
        ({ addressee, minutesOff, order }) =>
            Effect.gen(function* () {
                const { arrive, balances } = yield* seedBridgeRows(addressee, minutesOff);
                const rows = yield* arrive(order);
                const visible = yield* fetchVisibleTransactions;

                expect(yield* balances).toEqual([-IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, IBAN_BRIDGE_UAH_AMOUNT]);
                expect(visible).toHaveLength(1);
                expect(yield* readUserData(visible[0].id)).toEqual({ comment: 'For the holidays', tagIds: [expect.any(Number)] });
                yield* expectSecondConsolidationRunStable();

                yield* Effect.repeat(
                    Effect.flatMap(fetchVisibleTransactions, transactions =>
                        Effect.forEach(
                            transactions.filter(({ consolidationType }) => isDefined(consolidationType)),
                            ({ id }) => unconsolidateById(id)
                        )
                    ),
                    { until: isEmptyArray }
                );

                expect(new Set((yield* fetchVisibleTransactions).map(({ id }) => id))).toEqual(new Set(rows.map(({ id }) => id)));
                expect(yield* snapshotRows(rows.map(({ id }) => id))).toEqual(rows);
            })
    );

    it.effect.each([true, false])('keeps a second real manual transfer of the same amount visible when it comes first: %s', isFirst =>
        Effect.gen(function* () {
            const { arrive, balances, manualTransfer } = yield* seedBridgeRows('target', 0);
            const bankAndFirstTransfer = ['transfer', 'bridgeLegs', 'sourceExpense', 'targetIncome'] as const;

            yield* arrive(isFirst ? [] : bankAndFirstTransfer);
            yield* manualTransfer(30);
            yield* consolidateNewRow;
            yield* arrive(isFirst ? bankAndFirstTransfer : []);

            expect(yield* balances).toEqual([-2 * IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, 2 * IBAN_BRIDGE_UAH_AMOUNT]);
        })
    );

    it.effect('merges a manual transfer whose typed amount is slightly off into the bridge', () =>
        Effect.gen(function* () {
            const { arrive, balances, manualTransfer } = yield* seedBridgeRows('target', 0);
            yield* manualTransfer(0, Math.round(IBAN_BRIDGE_EUR_AMOUNT * 1.004));

            yield* arrive(['bridgeLegs', 'sourceExpense', 'targetIncome']);

            expect(yield* balances).toEqual([-IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, IBAN_BRIDGE_UAH_AMOUNT]);
        })
    );

    it.effect('merges a manual transfer whose typed amounts are slightly off into a bridge of one currency', () =>
        Effect.gen(function* () {
            const { bridgeAccount, sourceAccount, targetAccount, transferMccId } = yield* seedIbanBridgeTopology;
            yield* testDb
                .update(AccountEntityTable)
                .set({ instrumentId: targetAccount.instrumentId })
                .where(eq(AccountEntityTable.id, sourceAccount.id));
            const { bridgeIncome } = yield* seedIbanBridgeLegs(bridgeAccount.id, transferMccId);
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ exchangeRate: 1 })
                .where(eq(TransactionEntryEntityTable.transactionId, bridgeIncome.id));
            yield* testSeedService.directTransfer({
                exchangeRate: 1,
                operatedAt: IBAN_BRIDGE_OPERATED_AT,
                sourceAccountId: sourceAccount.id,
                sourceAmount: IBAN_BRIDGE_UAH_AMOUNT * 0.995,
                sourceEntryExchangeRate: 1,
                targetAccountId: targetAccount.id,
                targetAmount: IBAN_BRIDGE_UAH_AMOUNT * 0.995,
                toIban: null
            });

            yield* runConsolidation();

            yield* expectIbanBridgeBalances(
                [sourceAccount.id, bridgeAccount.id, targetAccount.id],
                -IBAN_BRIDGE_UAH_AMOUNT,
                IBAN_BRIDGE_UAH_AMOUNT
            );
        })
    );

    it.effect.each(BRIDGE_CASES)(
        'counts between one and all separate rows when the user separates every merge of $order over the $addressee IBAN, typed $minutesOff minutes off',
        ({ addressee, minutesOff, order }) =>
            Effect.gen(function* () {
                const transactionService = yield* TransactionService;
                const { arrive, balances } = yield* seedBridgeRows(addressee, minutesOff);

                yield* Effect.forEach([...order.map(row => [row]), [], []], rows =>
                    Effect.gen(function* () {
                        yield* arrive(rows);
                        const merges = (yield* fetchVisibleTransactions).filter(({ consolidationType }) => isDefined(consolidationType));
                        yield* Effect.forEach(merges, ({ id }) => transactionService.revertConsolidationByUser(id));
                        const [separateSource, , separateTarget] = yield* balances;
                        yield* consolidateNewRow;
                        const [source, bridge, target] = yield* balances;

                        expect(bridge).toBe(0);
                        expect(source).toBeGreaterThanOrEqual(separateSource);
                        expect(source).toBeLessThanOrEqual(Math.max(separateSource, -IBAN_BRIDGE_EUR_AMOUNT));
                        expect(target).toBeLessThanOrEqual(separateTarget);
                        expect(target).toBeGreaterThanOrEqual(Math.min(separateTarget, IBAN_BRIDGE_UAH_AMOUNT));
                    })
                );
            })
    );

    it.effect('keeps a manual transfer with a second received amount visible', () =>
        Effect.gen(function* () {
            const { accountIds, arrive, balances, manualTransfer } = yield* seedBridgeRows('target', 0);
            yield* arrive(['bridgeLegs', 'sourceExpense', 'targetIncome']);
            const { id } = yield* manualTransfer(0);
            yield* testDb.insert(TransactionEntryEntityTable).values({
                accountId: accountIds.target,
                amount: IBAN_BRIDGE_UAH_AMOUNT,
                transactionId: id,
                type: TransactionEntryTypeEnum.DEBIT
            });

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-2 * IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, 3 * IBAN_BRIDGE_UAH_AMOUNT]);
        })
    );

    it.effect('keeps a manual transfer of the same amount with a different received amount visible', () =>
        Effect.gen(function* () {
            const { arrive, balances, manualTransfer } = yield* seedBridgeRows('target', 0);
            yield* arrive(['bridgeLegs', 'sourceExpense', 'targetIncome']);
            yield* manualTransfer(90, IBAN_BRIDGE_EUR_AMOUNT, IBAN_BRIDGE_UAH_AMOUNT * 0.96);

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-2 * IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, IBAN_BRIDGE_UAH_AMOUNT * 1.96]);
        })
    );

    it.effect.each([{ payment: 'typed by hand' }, { payment: 'split' }])(
        'keeps an expense $payment next to a bridge without a bank expense',
        ({ payment }) =>
            Effect.gen(function* () {
                const { accountIds, arrive, balances, transferMccId } = yield* seedBridgeRows('target', 0);
                yield* arrive(['transfer', 'targetIncome', 'bridgeLegs']);
                const [source, bridge, target] = yield* balances;
                const { id } = yield* seedIbanBridgeSourceExpense(accountIds.source, transferMccId);
                const extra = payment === 'split' ? 37 * PRECISION : 0;
                yield* payment === 'split'
                    ? testDb
                          .insert(TransactionEntryEntityTable)
                          .values({ accountId: accountIds.source, amount: extra, transactionId: id, type: TransactionEntryTypeEnum.CREDIT })
                    : updateTransaction(id, withoutBank);

                yield* consolidateNewRow;

                expect(yield* balances).toEqual([source - IBAN_BRIDGE_EUR_AMOUNT - extra, bridge, target]);
            })
    );

    it.effect.each([{ payment: 'typed by hand' }, { payment: 'categorised by the user' }])(
        'keeps an income $payment next to a bridge without a bank income',
        ({ payment }) =>
            Effect.gen(function* () {
                const { accountIds, arrive, balances } = yield* seedBridgeRows('target', 0);
                yield* arrive(['transfer', 'bridgeLegs', 'sourceExpense']);
                const [source, bridge, target] = yield* balances;
                const { id } = yield* testSeedService.bankPairIncome(
                    { externalId: 'salary', operatedAt: IBAN_BRIDGE_OPERATED_AT },
                    { accountId: accountIds.target, amount: IBAN_BRIDGE_UAH_AMOUNT }
                );
                const category = yield* testSeedService.category('Salary');
                yield* payment === 'typed by hand'
                    ? updateTransaction(id, withoutBank)
                    : testDb
                          .update(TransactionEntryEntityTable)
                          .set({ categoryId: category.id, categorySource: CategorySourceEnum.USER })
                          .where(eq(TransactionEntryEntityTable.transactionId, id));

                yield* consolidateNewRow;

                expect(yield* balances).toEqual([source, bridge, target + IBAN_BRIDGE_UAH_AMOUNT]);
            })
    );

    it.effect('still merges an imported CSV expense into a bridge without a manual transfer', () =>
        Effect.gen(function* () {
            const { accountIds, arrive, balances, transferMccId } = yield* seedBridgeRows('target', 0);
            yield* arrive(['bridgeLegs', 'targetIncome']);
            const { id } = yield* seedIbanBridgeSourceExpense(accountIds.source, transferMccId);
            yield* updateTransaction(id, { externalSource: ExternalSourceEnum.CSV });

            yield* consolidateNewRow;

            expect(yield* balances).toEqual([-IBAN_BRIDGE_EUR_AMOUNT, 0, IBAN_BRIDGE_UAH_AMOUNT]);
        })
    );

    it.effect.each([{ rootSource: null }, { rootSource: ExternalSourceEnum.MONOBANK }])(
        'keeps a second payment next to a chain that an older version made from a transfer of source $rootSource',
        ({ rootSource }) =>
            Effect.gen(function* () {
                const { bridgeExpense, bridgeIncome, directTransfer, sourceAccount, targetAccount, transferMccId } =
                    yield* seedChainReclaimFixture({ consolidationType: TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER });
                yield* Effect.forEach([bridgeExpense, bridgeIncome], ({ id }) => parentConsolidationSource(id, directTransfer.id));
                yield* updateTransaction(directTransfer.id, { externalSource: rootSource });
                yield* isDefined(rootSource)
                    ? seedIbanBridgeSourceExpense(sourceAccount.id, transferMccId)
                    : testSeedService.directTransfer({
                          exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
                          operatedAt: new Date(IBAN_BRIDGE_OPERATED_AT.getTime() + 30 * MINUTE),
                          sourceAccountId: sourceAccount.id,
                          sourceAmount: IBAN_BRIDGE_EUR_AMOUNT,
                          sourceEntryExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
                          targetAccountId: targetAccount.id,
                          targetAmount: IBAN_BRIDGE_UAH_AMOUNT,
                          toIban: null
                      });

                yield* runConsolidation();

                expect(yield* fetchLedgerBalances([sourceAccount.id])).toEqual([[sourceAccount.id, -2 * IBAN_BRIDGE_EUR_AMOUNT]]);
            })
    );

    it.effect('keeps an income typed by hand next to a chain that an older version made from the manual transfer', () =>
        Effect.gen(function* () {
            const { bridgeExpense, bridgeIncome, directTransfer, targetAccount, transferMccId } = yield* seedChainReclaimFixture({
                consolidationType: TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER
            });
            yield* Effect.forEach([bridgeExpense, bridgeIncome], ({ id }) => parentConsolidationSource(id, directTransfer.id));
            yield* updateTransaction(directTransfer.id, { externalSource: null });
            const { id } = yield* seedIbanBridgeTargetIncome(targetAccount.id, transferMccId);
            yield* updateTransaction(id, withoutBank);

            yield* runConsolidation();

            expect(yield* fetchLedgerBalances([targetAccount.id])).toEqual([[targetAccount.id, 2 * IBAN_BRIDGE_UAH_AMOUNT]]);
        })
    );
});
