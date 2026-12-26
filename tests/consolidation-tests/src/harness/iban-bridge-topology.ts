import { expect } from 'bun:test';

import { ConsolidationCandidateRepository } from '@budgie/consolidation';
import { TransactionConsolidationTypeEnum } from '@budgie/contracts';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { fetchLedgerBalances, fetchLedgerEntry, fetchSingleCanonicalId } from './consolidation-revert-audit';
import { runConsolidation } from './run-consolidation';
import { testDb, testQueryService, testSeedService } from './test-context';

export const IBAN_BRIDGE_SOURCE_IBAN = 'UA-RECLAIM-SOURCE-EUR';
export const IBAN_BRIDGE_TARGET_IBAN = 'UA-RECLAIM-TARGET-UAH';
const IBAN_BRIDGE_BRIDGE_IBAN = 'UA-RECLAIM-BRIDGE-UAH';
export const IBAN_BRIDGE_EUR_AMOUNT = 1_658_290_000;
export const IBAN_BRIDGE_UAH_AMOUNT = 84_456_700_000;
export const IBAN_BRIDGE_UAH_TO_EUR_RATE = IBAN_BRIDGE_EUR_AMOUNT / IBAN_BRIDGE_UAH_AMOUNT;
const IBAN_BRIDGE_EUR_TO_UAH_RATE = IBAN_BRIDGE_UAH_AMOUNT / IBAN_BRIDGE_EUR_AMOUNT;
export const IBAN_BRIDGE_OPERATED_AT = new Date('2026-05-20T18:38:00');
export const IBAN_BRIDGE_TRANSFER_MCC = '4829';

export const seedIbanBridgeTopology = Effect.gen(function* () {
    const eur = yield* testSeedService.instrument({ code: 'EUR', name: 'Euro', symbol: 'EUR' });

    return {
        sourceAccount: yield* testSeedService.bankSyncAccount('Reclaim Source EUR', null, IBAN_BRIDGE_SOURCE_IBAN, eur.id),
        bridgeAccount: yield* testSeedService.bankSyncAccount('Reclaim Bridge UAH', null, IBAN_BRIDGE_BRIDGE_IBAN),
        targetAccount: yield* testSeedService.bankSyncAccount('Reclaim Target UAH', null, IBAN_BRIDGE_TARGET_IBAN),
        transferMccId: (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id
    };
});

export const seedIbanBridgeIncomeLeg = (bridgeAccountId: number, transferMccId: number) =>
    testSeedService.bankPairIncome(
        { externalId: 'reclaim-bridge-income', operatedAt: IBAN_BRIDGE_OPERATED_AT },
        {
            accountId: bridgeAccountId,
            amount: IBAN_BRIDGE_UAH_AMOUNT,
            exchangeRate: IBAN_BRIDGE_EUR_TO_UAH_RATE,
            mccCategoryId: transferMccId,
            toIban: IBAN_BRIDGE_SOURCE_IBAN
        }
    );

export const seedIbanBridgeLegs = (bridgeAccountId: number, transferMccId: number) =>
    Effect.gen(function* () {
        return {
            bridgeIncome: yield* seedIbanBridgeIncomeLeg(bridgeAccountId, transferMccId),
            bridgeExpense: yield* testSeedService.bankPairExpense(
                { externalId: 'reclaim-bridge-expense', operatedAt: IBAN_BRIDGE_OPERATED_AT },
                {
                    accountId: bridgeAccountId,
                    amount: IBAN_BRIDGE_UAH_AMOUNT,
                    mccCategoryId: transferMccId,
                    toIban: IBAN_BRIDGE_TARGET_IBAN
                }
            )
        };
    });

export const seedIbanBridgeSourceExpense = (
    sourceAccountId: number,
    transferMccId: number,
    toIban: string | null = IBAN_BRIDGE_TARGET_IBAN
) =>
    testSeedService.bankPairExpense(
        { externalId: 'reclaim-source-expense', operatedAt: IBAN_BRIDGE_OPERATED_AT },
        {
            accountId: sourceAccountId,
            amount: IBAN_BRIDGE_EUR_AMOUNT,
            exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
            mccCategoryId: transferMccId,
            toIban
        }
    );

export const seedIbanBridgeTargetIncome = (targetAccountId: number, transferMccId: number) =>
    testSeedService.bankPairIncome(
        { externalId: 'reclaim-target-income', operatedAt: IBAN_BRIDGE_OPERATED_AT },
        {
            accountId: targetAccountId,
            amount: IBAN_BRIDGE_UAH_AMOUNT,
            mccCategoryId: transferMccId
        }
    );

export const seedIbanBridgeCanonicalTransfer = (sourceAccountId: number, targetAccountId: number, toIban: string | null) =>
    testSeedService.directTransfer({
        consolidationType: TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER,
        exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
        operatedAt: IBAN_BRIDGE_OPERATED_AT,
        sourceAccountId,
        sourceAmount: IBAN_BRIDGE_EUR_AMOUNT,
        sourceEntryExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
        targetAccountId,
        targetAmount: IBAN_BRIDGE_UAH_AMOUNT,
        toIban
    });

export const parentConsolidationSource = (sourceTransactionId: number, canonicalTransactionId: number) =>
    Effect.gen(function* () {
        yield* testDb.run(
            sql`UPDATE transaction_entries SET original_transaction_id = ${sourceTransactionId}, transaction_id = ${canonicalTransactionId} WHERE transaction_id = ${sourceTransactionId}`
        );
        yield* testDb.run(
            sql`UPDATE transactions SET consolidation_parent_transaction_id = ${canonicalTransactionId} WHERE id = ${sourceTransactionId}`
        );
    });

export const seedBridgeAddressedDuplicateBeforeCanonical = Effect.fnUntraced(function* () {
    const topology = yield* seedIbanBridgeTopology;
    const legs = yield* seedIbanBridgeLegs(topology.bridgeAccount.id, topology.transferMccId);

    return {
        ...topology,
        ...legs,
        sourceExpense: yield* seedIbanBridgeSourceExpense(topology.sourceAccount.id, topology.transferMccId, topology.bridgeAccount.iban),
        targetIncome: yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId)
    };
});

export const expectIbanBridgeBalances = Effect.fnUntraced(function* (
    accountIds: [number, number, number],
    sourceAmount: number,
    targetAmount: number
) {
    expect(yield* fetchLedgerBalances(accountIds)).toEqual([
        [accountIds[0], sourceAmount],
        [accountIds[1], 0],
        [accountIds[2], targetAmount]
    ]);
});

export const seedIbanBridgeCanonicalDuplicateFixture = Effect.fnUntraced(function* () {
    const topology = yield* seedIbanBridgeTopology;
    const legs = yield* seedIbanBridgeLegs(topology.bridgeAccount.id, topology.transferMccId);

    yield* runConsolidation();

    const canonicalId = (yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER))[0].id;
    const originalSourceExpense = yield* seedIbanBridgeSourceExpense(topology.sourceAccount.id, topology.transferMccId);
    const originalTargetIncome = yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId);

    yield* parentConsolidationSource(originalSourceExpense.id, canonicalId);
    yield* parentConsolidationSource(originalTargetIncome.id, canonicalId);

    return {
        ...topology,
        ...legs,
        originalSourceExpense,
        originalTargetIncome,
        sourceExpense: yield* seedIbanBridgeSourceExpense(topology.sourceAccount.id, topology.transferMccId),
        targetIncome: yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId)
    };
});

export const expectBridgeLedgerAmounts = (canonicalId: number, sourceAccountId: number, targetAccountId: number) =>
    Effect.gen(function* () {
        expect((yield* fetchLedgerEntry(canonicalId, sourceAccountId)).amount).toBe(IBAN_BRIDGE_EUR_AMOUNT);
        expect((yield* fetchLedgerEntry(canonicalId, targetAccountId)).amount).toBe(IBAN_BRIDGE_UAH_AMOUNT);
    });

export const fetchBridgeCanonicalId = fetchSingleCanonicalId(TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER);

export const seedIbanBridgeDuplicatePairFixture = Effect.fnUntraced(function* () {
    const topology = yield* seedIbanBridgeTopology;
    const accountIds: [number, number, number] = [topology.sourceAccount.id, topology.bridgeAccount.id, topology.targetAccount.id];

    yield* seedIbanBridgeLegs(topology.bridgeAccount.id, topology.transferMccId);
    yield* runConsolidation();

    const canonicalId = yield* fetchBridgeCanonicalId;
    const sourceExpense = yield* seedIbanBridgeSourceExpense(
        topology.sourceAccount.id,
        topology.transferMccId,
        topology.bridgeAccount.iban
    );
    const targetIncome = yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId);
    const duplicatePair = yield* testSeedService.directTransfer({
        consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR,
        exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
        operatedAt: new Date(IBAN_BRIDGE_OPERATED_AT.getTime() + 1000),
        sourceAccountId: topology.sourceAccount.id,
        sourceAmount: IBAN_BRIDGE_EUR_AMOUNT,
        sourceEntryExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
        targetAccountId: topology.targetAccount.id,
        targetAmount: IBAN_BRIDGE_UAH_AMOUNT,
        toIban: topology.bridgeAccount.iban
    });

    yield* parentConsolidationSource(sourceExpense.id, duplicatePair.id);
    yield* parentConsolidationSource(targetIncome.id, duplicatePair.id);

    return { ...topology, accountIds, canonicalId, duplicatePair, sourceExpense, targetIncome };
});

export const countCanonicalDuplicateCandidates = Effect.fnUntraced(function* () {
    const consolidationCandidateRepository = yield* ConsolidationCandidateRepository;

    return (yield* consolidationCandidateRepository.findIbanBridgeCanonicalDuplicateCandidates(null)).length;
});
