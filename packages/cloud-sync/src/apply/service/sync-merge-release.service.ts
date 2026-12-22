import { UnconsolidationService } from '@budgie/consolidation';
import {
    isPreExistingCanonical,
    TransactionConsolidationRepository,
    TransactionEntryRepository,
    TransactionRepository
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray } from '@rnw-community/shared';

import { SyncAccountBalanceRefresher } from './sync-account-balance-refresher.service';

export class SyncMergeReleaseService extends Context.Service<SyncMergeReleaseService>()('@budgie/cloud-sync/SyncMergeReleaseService', {
    make: Effect.gen(function* () {
        const transactionRepository = yield* TransactionRepository;
        const transactionConsolidationRepository = yield* TransactionConsolidationRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const unconsolidationService = yield* UnconsolidationService;
        const balanceRefresher = yield* SyncAccountBalanceRefresher;

        return {
            returnEntries: Effect.fn('SyncMergeReleaseService.returnEntries')(function* (mergeId: number) {
                yield* transactionConsolidationRepository.deleteMovedEntriesHeldByOriginals(mergeId);
                yield* transactionEntryRepository.moveBackToOriginalTransactions(mergeId);
            }),
            separate: Effect.fn('SyncMergeReleaseService.separate')(function* (mergeIds: readonly number[]) {
                if (isEmptyArray(mergeIds)) {
                    return [];
                }

                const merges = yield* transactionRepository.findByIds([...mergeIds]);
                const syntheticMergeIds = merges.filter(merge => !isPreExistingCanonical(merge)).map(({ id }) => id);
                const accountIds = yield* unconsolidationService.collectAffectedAccountIds(syntheticMergeIds);

                yield* Effect.forEach(
                    syntheticMergeIds,
                    mergeId =>
                        Effect.andThen(
                            transactionConsolidationRepository.deleteMovedEntriesHeldByOriginals(mergeId),
                            unconsolidationService.unconsolidateById(mergeId)
                        ),
                    { discard: true }
                );
                yield* balanceRefresher.refresh(accountIds);

                return accountIds;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeReleaseService, SyncMergeReleaseService.make).pipe(
        Layer.provide([
            TransactionRepository.layer,
            TransactionConsolidationRepository.layer,
            TransactionEntryRepository.layer,
            UnconsolidationService.layer
        ])
    );
}
