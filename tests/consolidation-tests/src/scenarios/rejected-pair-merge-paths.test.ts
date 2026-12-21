import { ExternalSourceEnum, TransactionConsolidationTypeEnum, TransactionRejectedGroupRepository } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
    APPLE_PAY_CAPTURE_BASE_OPERATED_AT as BASE_TIME,
    APPLE_PAY_CAPTURE_MINUTE_MS as MINUTE_MS,
    addMilliseconds,
    expectCaptureMerged,
    expectNotMerged,
    seedApplePayCardAccount
} from '../harness/apple-pay-capture-fixture';
import { seedPurchaseBank, seedPurchaseCapture } from '../harness/apple-pay-capture-scenario';
import { seedManualSupersessionCandidate } from '../harness/iban-bridge-supersession-fixture';
import {
    fetchBridgeCanonicalId,
    IBAN_BRIDGE_OPERATED_AT,
    IBAN_BRIDGE_UAH_AMOUNT,
    seedIbanBridgeLegs,
    seedIbanBridgeSourceExpense,
    seedIbanBridgeTargetIncome,
    parentConsolidationSource,
    seedIbanBridgeCanonicalTransfer,
    seedIbanBridgeTopology
} from '../harness/iban-bridge-topology';
import {
    buildManualExpenseDuplicateAmount,
    seedManualExpenseDuplicateAccounts,
    seedManualExpenseDuplicatePairs
} from '../harness/manual-expense-duplicate-fixture';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const seedBankAtMinutes = (accountId: number, externalId: string, minutes: number) =>
    seedPurchaseBank(accountId, { externalId, operatedAt: addMilliseconds(BASE_TIME, minutes * MINUTE_MS) });

const seedReceiptAtMinutes = (accountId: number, minutes: number) =>
    seedPurchaseBank(accountId, {
        source: ExternalSourceEnum.RECEIPT,
        externalId: 'receipt-1',
        operatedAt: addMilliseconds(BASE_TIME, minutes * MINUTE_MS)
    });

const seedEarlierBankAndCapture = Effect.fnUntraced(function* (accountId: number) {
    const farBank = yield* seedBankAtMinutes(accountId, 'bank-far', -20);
    const capture = yield* seedPurchaseCapture(accountId, { operatedAt: BASE_TIME });

    return { farBank, capture };
});

const seedNearBankFarBankAndCapture = Effect.fnUntraced(function* () {
    const card = yield* seedApplePayCardAccount('Card');
    const nearBank = yield* seedBankAtMinutes(card.id, 'bank-near', 5);
    const { farBank, capture } = yield* seedEarlierBankAndCapture(card.id);

    return { card, nearBank, farBank, capture };
});

const seedBridgeCanonicalWithAbsorbedSource = Effect.fnUntraced(function* () {
    const topology = yield* seedIbanBridgeTopology;

    yield* seedIbanBridgeLegs(topology.bridgeAccount.id, topology.transferMccId);

    const sourceExpense = yield* seedIbanBridgeSourceExpense(
        topology.sourceAccount.id,
        topology.transferMccId,
        topology.bridgeAccount.iban
    );

    yield* runConsolidation();

    return { topology, sourceExpense, canonicalId: yield* fetchBridgeCanonicalId };
});

const expectEndLegNotClaimed = Effect.fnUntraced(function* (
    topology: Effect.Success<ReturnType<typeof seedBridgeCanonicalWithAbsorbedSource>>['topology'],
    sourceExpenseId: number
) {
    const targetIncome = yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId);

    yield* rebuildStoredBalances;
    yield* testSeedService.rejectedGroup([sourceExpenseId, targetIncome.id]);
    yield* runConsolidation();

    expect((yield* testQueryService.fetchTransactionById(targetIncome.id)).consolidationParentTransactionId).toBeNull();
});

const separateAndExpectFarBankMerged = Effect.fnUntraced(function* (
    separated: readonly [number, number],
    farBankId: number,
    captureId: number
) {
    yield* testSeedService.rejectedGroup(separated);

    expect((yield* runConsolidation()).consolidated).toBe(1);
    yield* expectCaptureMerged(farBankId, captureId);
});

layer(TestLayer)('consolidation/rejected-pair-merge-paths', it => {
    it.effect('pairs a capture with the next bank row after the user separated it from the nearest one', () =>
        Effect.gen(function* () {
            const { nearBank, farBank, capture } = yield* seedNearBankFarBankAndCapture();

            yield* separateAndExpectFarBankMerged([nearBank.id, capture.id], farBank.id, capture.id);
            yield* expectNotMerged([nearBank.id]);
        })
    );

    it.effect('pairs a capture with the earlier charge when the nearest charge absorbed a receipt the user separated from it', () =>
        Effect.gen(function* () {
            const card = yield* seedApplePayCardAccount('Card');
            const nearBank = yield* seedBankAtMinutes(card.id, 'bank-near', 5);
            const receipt = yield* seedReceiptAtMinutes(card.id, 6);

            expect((yield* runConsolidation()).consolidated).toBe(1);
            expect((yield* testQueryService.fetchTransactionById(receipt.id)).consolidationParentTransactionId).toBe(nearBank.id);

            const { farBank, capture } = yield* seedEarlierBankAndCapture(card.id);

            yield* separateAndExpectFarBankMerged([receipt.id, capture.id], farBank.id, capture.id);
        })
    );

    it.effect(
        'pairs a capture with the earlier charge when the nearest charge was separated from a receipt two levels under the capture',
        () =>
            Effect.gen(function* () {
                const { card, nearBank, farBank, capture } = yield* seedNearBankFarBankAndCapture();
                const middleReceipt = yield* seedReceiptAtMinutes(card.id, 1);
                const deepReceipt = yield* seedPurchaseBank(card.id, {
                    source: ExternalSourceEnum.RECEIPT,
                    externalId: 'receipt-2',
                    operatedAt: addMilliseconds(BASE_TIME, 2 * MINUTE_MS)
                });

                yield* parentConsolidationSource(middleReceipt.id, capture.id);
                yield* parentConsolidationSource(deepReceipt.id, middleReceipt.id);
                yield* testDb.run(
                    sql`UPDATE transactions SET consolidation_type = ${TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE} WHERE id = ${capture.id}`
                );
                yield* rebuildStoredBalances;
                yield* separateAndExpectFarBankMerged([nearBank.id, deepReceipt.id], farBank.id, capture.id);
                yield* expectNotMerged([nearBank.id]);
            })
    );

    it.effect('pairs a capture with the earlier charge when the nearest charge was separated from a receipt the capture absorbed', () =>
        Effect.gen(function* () {
            const { card, nearBank, farBank, capture } = yield* seedNearBankFarBankAndCapture();
            const receipt = yield* seedReceiptAtMinutes(card.id, 1);

            yield* parentConsolidationSource(receipt.id, capture.id);
            yield* testDb.run(
                sql`UPDATE transactions SET consolidation_type = ${TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE} WHERE id = ${capture.id}`
            );
            yield* rebuildStoredBalances;
            yield* separateAndExpectFarBankMerged([nearBank.id, receipt.id], farBank.id, capture.id);
            yield* expectNotMerged([nearBank.id]);
        })
    );

    it.effect('pairs a manual expense with the other synced duplicate after the user separated it from the first', () =>
        Effect.gen(function* () {
            const accounts = yield* seedManualExpenseDuplicateAccounts();

            yield* seedManualExpenseDuplicatePairs(accounts, [0, 1, 2]);

            const amount = buildManualExpenseDuplicateAmount(3);
            const operatedAt = new Date('2026-03-01T10:00:00Z');
            const firstSynced = yield* testSeedService.bankPairExpense(
                { externalId: 'ambiguous-synced-1', operatedAt },
                { accountId: accounts.syncedAccount.id, amount }
            );
            const secondSynced = yield* testSeedService.bankPairExpense(
                { externalId: 'ambiguous-synced-2', operatedAt },
                { accountId: accounts.syncedAccount.id, amount }
            );
            const manual = yield* testSeedService.manualExpense({ accountId: accounts.manualAccount.id, amount, operatedAt });

            yield* testSeedService.rejectedGroup([firstSynced.id, manual.id]);

            expect((yield* runConsolidation()).consolidated).toBe(4);
            expect((yield* testQueryService.fetchTransactionById(manual.id)).consolidationParentTransactionId).toBe(secondSynced.id);
            expect((yield* testQueryService.fetchTransactionById(firstSynced.id)).consolidationType).toBeNull();
        })
    );

    it.effect('does not absorb a receipt into a bank row next to a capture the user separated from that receipt', () =>
        Effect.gen(function* () {
            const card = yield* seedApplePayCardAccount('Card');
            const bank = yield* seedPurchaseBank(card.id);
            const capture = yield* seedPurchaseCapture(card.id);

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* expectCaptureMerged(bank.id, capture.id);

            const receipt = yield* seedReceiptAtMinutes(card.id, 2);

            yield* testSeedService.rejectedGroup([capture.id, receipt.id]);

            yield* runConsolidation();

            expect((yield* testQueryService.fetchTransactionById(receipt.id)).consolidationParentTransactionId).toBeNull();
        })
    );

    it.effect('does not claim a bridge end leg the user separated from an end leg the bridge canonical already absorbed', () =>
        Effect.gen(function* () {
            const { topology, sourceExpense, canonicalId } = yield* seedBridgeCanonicalWithAbsorbedSource();

            expect((yield* testQueryService.fetchTransactionById(sourceExpense.id)).consolidationParentTransactionId).toBe(canonicalId);
            yield* expectEndLegNotClaimed(topology, sourceExpense.id);
        })
    );

    it.effect('claims the next end leg when the user separated the nearest one from the bridge canonical', () =>
        Effect.gen(function* () {
            const { topology, sourceExpense, canonicalId } = yield* seedBridgeCanonicalWithAbsorbedSource();
            const nearTargetIncome = yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId);
            const laterTargetIncome = yield* testSeedService.bankPairIncome(
                { externalId: 'reclaim-target-income-later', operatedAt: new Date(IBAN_BRIDGE_OPERATED_AT.getTime() + 30_000) },
                { accountId: topology.targetAccount.id, amount: IBAN_BRIDGE_UAH_AMOUNT, mccCategoryId: topology.transferMccId }
            );

            yield* rebuildStoredBalances;
            yield* testSeedService.rejectedGroup([sourceExpense.id, nearTargetIncome.id]);
            yield* runConsolidation();

            expect((yield* testQueryService.fetchTransactionById(nearTargetIncome.id)).consolidationParentTransactionId).toBeNull();
            expect((yield* testQueryService.fetchTransactionById(laterTargetIncome.id)).consolidationParentTransactionId).toBe(canonicalId);
        })
    );

    it.effect('does not claim an end leg the user separated from a transaction absorbed two levels deep', () =>
        Effect.gen(function* () {
            const { topology, sourceExpense, canonicalId } = yield* seedBridgeCanonicalWithAbsorbedSource();
            const intermediate = yield* seedIbanBridgeCanonicalTransfer(topology.sourceAccount.id, topology.bridgeAccount.id, null);

            yield* testDb.run(
                sql`UPDATE transactions SET consolidation_parent_transaction_id = ${intermediate.id} WHERE id = ${sourceExpense.id}`
            );
            yield* testDb.run(
                sql`UPDATE transactions SET consolidation_parent_transaction_id = ${canonicalId} WHERE id = ${intermediate.id}`
            );
            yield* expectEndLegNotClaimed(topology, sourceExpense.id);
        })
    );

    it.effect('finds a rejected group among every nested descendant of a canonical', () =>
        Effect.gen(function* () {
            const { sourceAccount, supersededCanonical, canonical, bridgeIncome } = yield* seedManualSupersessionCandidate();
            const nestedChild = yield* testSeedService.bankPairExpense(
                { externalId: 'nested-child', operatedAt: BASE_TIME },
                { accountId: sourceAccount.id, amount: 1000 }
            );

            yield* parentConsolidationSource(nestedChild.id, supersededCanonical.id);
            yield* testDb.run(
                sql`UPDATE transactions SET consolidation_parent_transaction_id = ${canonical.id} WHERE id = ${supersededCanonical.id}`
            );
            yield* testSeedService.rejectedGroup([nestedChild.id, bridgeIncome.id]);

            const hasRejectedGroup = (transactionIds: readonly number[]) =>
                Effect.flatMap(TransactionRejectedGroupRepository, repository => repository.hasRejectedGroup(transactionIds)).pipe(
                    Effect.provide(TransactionRejectedGroupRepository.layer)
                );

            expect(yield* hasRejectedGroup([canonical.id])).toBe(true);
            expect(yield* hasRejectedGroup([supersededCanonical.id])).toBe(false);
        })
    );
});
