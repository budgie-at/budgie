import { ExternalSourceEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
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
import {
    fetchBridgeCanonicalId,
    seedIbanBridgeLegs,
    seedIbanBridgeSourceExpense,
    seedIbanBridgeTargetIncome,
    seedIbanBridgeTopology
} from '../harness/iban-bridge-topology';
import {
    buildManualExpenseDuplicateAmount,
    seedManualExpenseDuplicateAccounts,
    seedManualExpenseDuplicatePairs
} from '../harness/manual-expense-duplicate-fixture';
import { rejectTransactionPair } from '../harness/reject-transaction-pair';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

layer(TestLayer)('consolidation/rejected-pair-merge-paths', it => {
    it.effect('pairs a capture with the next bank row after the user separated it from the nearest one', () =>
        Effect.gen(function* () {
            const card = yield* seedApplePayCardAccount('Card');
            const nearBank = yield* seedPurchaseBank(card.id, {
                externalId: 'bank-near',
                operatedAt: addMilliseconds(BASE_TIME, 5 * MINUTE_MS)
            });
            const farBank = yield* seedPurchaseBank(card.id, {
                externalId: 'bank-far',
                operatedAt: addMilliseconds(BASE_TIME, -20 * MINUTE_MS)
            });
            const capture = yield* seedPurchaseCapture(card.id, { operatedAt: BASE_TIME });

            yield* rejectTransactionPair(nearBank.id, capture.id);

            expect((yield* runConsolidation()).consolidated).toBe(1);
            yield* expectCaptureMerged(farBank.id, capture.id);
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

            yield* rejectTransactionPair(firstSynced.id, manual.id);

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

            const receipt = yield* seedPurchaseBank(card.id, {
                source: ExternalSourceEnum.RECEIPT,
                externalId: 'receipt-1',
                operatedAt: addMilliseconds(BASE_TIME, 2 * MINUTE_MS)
            });

            yield* rejectTransactionPair(capture.id, receipt.id);

            yield* runConsolidation();

            expect((yield* testQueryService.fetchTransactionById(receipt.id)).consolidationParentTransactionId).toBeNull();
        })
    );

    it.effect('does not claim a bridge end leg the user separated from an end leg the bridge canonical already absorbed', () =>
        Effect.gen(function* () {
            const topology = yield* seedIbanBridgeTopology;

            yield* seedIbanBridgeLegs(topology.bridgeAccount.id, topology.transferMccId);

            const sourceExpense = yield* seedIbanBridgeSourceExpense(
                topology.sourceAccount.id,
                topology.transferMccId,
                topology.bridgeAccount.iban
            );

            yield* runConsolidation();

            const canonicalId = yield* fetchBridgeCanonicalId;

            expect((yield* testQueryService.fetchTransactionById(sourceExpense.id)).consolidationParentTransactionId).toBe(canonicalId);

            const targetIncome = yield* seedIbanBridgeTargetIncome(topology.targetAccount.id, topology.transferMccId);

            yield* rebuildStoredBalances;
            yield* rejectTransactionPair(sourceExpense.id, targetIncome.id);
            yield* runConsolidation();

            expect((yield* testQueryService.fetchTransactionById(targetIncome.id)).consolidationParentTransactionId).toBeNull();
        })
    );
});
