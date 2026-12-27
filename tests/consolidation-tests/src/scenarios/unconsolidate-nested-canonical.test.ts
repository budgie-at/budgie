import { ExternalSourceEnum, TransactionConsolidationTypeEnum, TransactionEntityTable } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
    CHAIN_RECLAIM_STALE_RATE_MULTIPLIER,
    expectAbsorbedIntoExistingTransfer,
    seedChainReclaimFixture,
    seedNestedChainReclaimFixture
} from '../harness/chain-reclaim-fixture';
import {
    expectCanonicalDeleted,
    expectRevertRemovedCanonical,
    expectSourcesRestored,
    fetchLedgerBalances,
    fetchMovedSourceIds,
    fetchOwnLedgerEntries,
    fetchSingleCanonicalId
} from '../harness/consolidation-revert-audit';
import { IBAN_BRIDGE_SOURCE_IBAN, IBAN_BRIDGE_UAH_AMOUNT, IBAN_BRIDGE_UAH_TO_EUR_RATE } from '../harness/iban-bridge-topology';
import { runConsolidation } from '../harness/run-consolidation';
import { testDb, testQueryService, unconsolidateById, TestLayer } from '../harness/test-context';

const NESTED_PAIR_LEDGER_ENTRY_COUNT = 2;
const STALE_DIRECT_TRANSFER = {
    directExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE * CHAIN_RECLAIM_STALE_RATE_MULTIPLIER,
    directToIban: IBAN_BRIDGE_SOURCE_IBAN
};

const byTransactionId = (left: number, right: number): number => left - right;

const expectRestoredNestedPair = (pairTransactionId: number, childTransactionIds: number[]) =>
    Effect.gen(function* () {
        const restoredPair = yield* testQueryService.fetchTransactionById(pairTransactionId);

        expect(restoredPair.consolidationParentTransactionId).toBeNull();
        expect(restoredPair.deletedAt).toBeNull();
        expect(restoredPair.consolidationType).toBe(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
        expect(yield* fetchOwnLedgerEntries(pairTransactionId)).toHaveLength(NESTED_PAIR_LEDGER_ENTRY_COUNT);
        expect((yield* testQueryService.fetchChildTransactionIds(pairTransactionId)).sort(byTransactionId)).toEqual(
            [...childTransactionIds].sort(byTransactionId)
        );
        expect(yield* fetchMovedSourceIds(pairTransactionId)).toEqual([...childTransactionIds].sort(byTransactionId));
    });

layer(TestLayer)('consolidation/unconsolidate-nested-canonical', it => {
    it.effect('restores the nested transfer pair with its own children when the rebuilt outer canonical is reverted', () =>
        Effect.gen(function* () {
            const { bridgeExpense, bridgeIncome, directTransfer, sourceExpense, targetIncome } =
                yield* seedNestedChainReclaimFixture(STALE_DIRECT_TRANSFER);

            yield* runConsolidation();
            const outerCanonicalId = yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER);
            yield* unconsolidateById(outerCanonicalId);

            expect(outerCanonicalId).not.toBe(directTransfer.id);
            yield* expectCanonicalDeleted(outerCanonicalId);
            yield* expectRestoredNestedPair(directTransfer.id, [sourceExpense.id, targetIncome.id]);
            yield* expectSourcesRestored([bridgeIncome.id, bridgeExpense.id]);
        })
    );

    it.effect('restores the raw chain sources when the restored nested transfer pair is reverted in turn', () =>
        Effect.gen(function* () {
            const { bridgeAccount, directTransfer, sourceAccount, sourceExpense, targetAccount, targetIncome } =
                yield* seedNestedChainReclaimFixture(STALE_DIRECT_TRANSFER);
            const accountIds = [sourceAccount.id, bridgeAccount.id, targetAccount.id];
            const balancesBeforeConsolidation = yield* fetchLedgerBalances(accountIds);

            yield* runConsolidation();
            yield* unconsolidateById(yield* fetchSingleCanonicalId(TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER));
            expect(yield* fetchLedgerBalances(accountIds)).toEqual(balancesBeforeConsolidation);

            yield* unconsolidateById(directTransfer.id);

            yield* expectRevertRemovedCanonical(directTransfer.id, [sourceExpense.id, targetIncome.id]);
            expect(yield* fetchLedgerBalances(accountIds)).toEqual(balancesBeforeConsolidation);
        })
    );

    it.effect('#2480 gives the other bridge payment back when one is deleted from a kept transfer', () =>
        Effect.gen(function* () {
            const { bridgeAccount, bridgeExpense, bridgeIncome, directTransfer } = yield* seedChainReclaimFixture({
                consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR
            });

            yield* testDb
                .update(TransactionEntityTable)
                .set({ externalId: 'bank-transfer', externalSource: ExternalSourceEnum.MONOBANK })
                .where(eq(TransactionEntityTable.id, directTransfer.id));
            yield* runConsolidation();
            yield* expectAbsorbedIntoExistingTransfer(directTransfer.id, bridgeIncome.id, bridgeExpense.id);

            yield* Effect.flatMap(TransactionService, service => service.deleteById(bridgeIncome.id));

            yield* expectSourcesRestored([bridgeExpense.id]);
            expect(yield* fetchLedgerBalances([bridgeAccount.id])).toEqual([[bridgeAccount.id, -IBAN_BRIDGE_UAH_AMOUNT]]);
        })
    );
});
