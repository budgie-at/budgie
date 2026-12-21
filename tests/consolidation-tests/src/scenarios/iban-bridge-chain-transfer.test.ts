import { TransactionConsolidationTypeEnum } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import {
    expectRevertRestoresSources,
    fetchMovedSourceIds,
    fetchSingleCanonicalId,
    revertSingleCanonical
} from '../harness/consolidation-revert-audit';
import {
    IBAN_BRIDGE_OPERATED_AT,
    IBAN_BRIDGE_UAH_AMOUNT,
    seedIbanBridgeLegs,
    seedIbanBridgeSourceExpense,
    seedIbanBridgeTargetIncome,
    seedIbanBridgeTopology,
    expectBridgeLedgerAmounts
} from '../harness/iban-bridge-topology';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, TestLayer, testQueryService, testSeedService } from '../harness/test-context';

const byTransactionId = (left: number, right: number): number => left - right;

const seedIbanBridgeChainFixture = () =>
    Effect.gen(function* () {
        const topology = yield* seedIbanBridgeTopology;

        return {
            ...topology,
            ...(yield* seedIbanBridgeLegs(topology.bridgeAccount.id, topology.transferMccId)),
            sourceExpense: yield* seedIbanBridgeSourceExpense(topology.sourceAccount.id, topology.transferMccId),
            targetIncome: yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId)
        };
    });

const fetchRootTransactionId = (transactionId: number) =>
    Effect.gen(function* () {
        let current = yield* testQueryService.fetchTransactionById(transactionId);

        while (isDefined(current.consolidationParentTransactionId)) {
            current = yield* testQueryService.fetchTransactionById(current.consolidationParentTransactionId);
        }

        return current.id;
    });

const fetchChainCanonicalId = () => fetchSingleCanonicalId(TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER);

const revertChainCanonical = () => revertSingleCanonical(TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER);

layer(TestLayer)('consolidation/iban-bridge-chain-transfer', it => {
    it.effect('builds one canonical from the four legs of a bridged chain', () =>
        Effect.gen(function* () {
            const { bridgeExpense, bridgeIncome, sourceAccount, sourceExpense, targetAccount, targetIncome } =
                yield* seedIbanBridgeChainFixture();

            const result = yield* runConsolidation();
            const canonicalId = yield* fetchChainCanonicalId();

            expect(result.consolidated).toBe(1);
            expect(yield* fetchMovedSourceIds(canonicalId)).toEqual(
                [sourceExpense.id, bridgeIncome.id, bridgeExpense.id, targetIncome.id].sort(byTransactionId)
            );
            yield* expectBridgeLedgerAmounts(canonicalId, sourceAccount.id, targetAccount.id);
        })
    );

    it.effect('restores all four chain legs and account balances when the chain canonical is reverted', () =>
        Effect.gen(function* () {
            const { bridgeAccount, bridgeExpense, bridgeIncome, sourceAccount, sourceExpense, targetAccount, targetIncome } =
                yield* seedIbanBridgeChainFixture();

            yield* expectRevertRestoresSources({
                accountIds: [sourceAccount.id, bridgeAccount.id, targetAccount.id],
                consolidationType: TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER,
                sourceTransactionIds: [sourceExpense.id, bridgeIncome.id, bridgeExpense.id, targetIncome.id]
            });
        })
    );

    it.effect('rebuilds the same chain canonical shape after a revert', () =>
        Effect.gen(function* () {
            const { sourceExpense, bridgeIncome, bridgeExpense, targetIncome } = yield* seedIbanBridgeChainFixture();

            yield* runConsolidation();
            yield* revertChainCanonical();
            const repeatedResult = yield* runConsolidation();

            expect(repeatedResult.consolidated).toBe(1);
            expect(yield* fetchMovedSourceIds(yield* fetchChainCanonicalId())).toEqual(
                [sourceExpense.id, bridgeIncome.id, bridgeExpense.id, targetIncome.id].sort(byTransactionId)
            );
        })
    );

    it.effect('merges a sub-transfer of a separated chain again but never the whole separated chain', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const { sourceExpense, bridgeIncome, bridgeExpense, targetIncome } = yield* seedIbanBridgeChainFixture();
            const legIds = [sourceExpense.id, bridgeIncome.id, bridgeExpense.id, targetIncome.id];

            yield* runConsolidation();
            yield* transactionService.revertConsolidationByUser(yield* fetchChainCanonicalId());

            expect((yield* runConsolidation()).consolidated).toBeGreaterThan(0);
            expect(yield* runConsolidation()).toMatchObject({ consolidated: 0 });

            const rootIds = yield* Effect.forEach(legIds, fetchRootTransactionId);

            expect(rootIds.filter((rootId, index) => rootId !== legIds[index])).not.toHaveLength(0);
            expect(new Set(rootIds).size).toBeGreaterThan(1);
        })
    );

    it.effect('builds the chain with the next target income when the user separated the nearest one', () =>
        Effect.gen(function* () {
            const { targetAccount, transferMccId, sourceExpense, bridgeIncome, bridgeExpense, targetIncome } =
                yield* seedIbanBridgeChainFixture();
            const laterTargetIncome = yield* testSeedService.bankPairIncome(
                { externalId: 'reclaim-target-income-later', operatedAt: new Date(IBAN_BRIDGE_OPERATED_AT.getTime() + 30_000) },
                { accountId: targetAccount.id, amount: IBAN_BRIDGE_UAH_AMOUNT, mccCategoryId: transferMccId }
            );

            yield* rebuildStoredBalances;
            yield* testSeedService.rejectedGroup([sourceExpense.id, bridgeIncome.id, bridgeExpense.id, targetIncome.id]);

            expect((yield* runConsolidation()).consolidated).toBeGreaterThan(0);
            expect(yield* fetchMovedSourceIds(yield* fetchChainCanonicalId())).toEqual(
                [sourceExpense.id, bridgeIncome.id, bridgeExpense.id, laterTargetIncome.id].sort(byTransactionId)
            );
        })
    );
});
