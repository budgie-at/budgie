import { UnconsolidationService } from '@budgie/consolidation';
import { isPreExistingCanonical, TransactionConsolidationRepository, TransactionRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { SyncAccountBalanceRefresher } from './sync-account-balance-refresher.service';

export class SyncMergeReleaseService extends Context.Service<SyncMergeReleaseService>()('@budgie/cloud-sync/SyncMergeReleaseService', {
    make: Effect.gen(function* () {
        const transactionRepository = yield* TransactionRepository;
        const transactionConsolidationRepository = yield* TransactionConsolidationRepository;
        const unconsolidationService = yield* UnconsolidationService;
        const balanceRefresher = yield* SyncAccountBalanceRefresher;

        const findOuterMergeId = (mergeId: number) =>
            transactionConsolidationRepository
                .findConsolidationParentsByIds([mergeId])
                .pipe(Effect.map(merges => merges.at(0)?.consolidationParentTransactionId ?? null));

        return {
            returnEntries: (mergeId: number) => unconsolidationService.returnEntries(mergeId),
            findOuterMergeIds: Effect.fn('SyncMergeReleaseService.findOuterMergeIds')(function* (mergeId: number) {
                const outerMergeIds: number[] = [];
                let outerMergeId = yield* findOuterMergeId(mergeId);

                while (isDefined(outerMergeId) && !outerMergeIds.includes(outerMergeId)) {
                    outerMergeIds.unshift(outerMergeId);
                    outerMergeId = yield* findOuterMergeId(outerMergeId);
                }

                return outerMergeIds;
            }),
            separate: Effect.fn('SyncMergeReleaseService.separate')(function* (mergeIds: readonly number[]) {
                if (isEmptyArray(mergeIds)) {
                    return [];
                }

                const merges = yield* transactionRepository.findByIds([...mergeIds]);
                const syntheticIds = new Set(merges.filter(merge => !isPreExistingCanonical(merge)).map(({ id }) => id));
                const syntheticMergeIds = mergeIds.filter(mergeId => syntheticIds.has(mergeId));
                const accountIds = yield* unconsolidationService.collectAffectedAccountIds(syntheticMergeIds);

                yield* Effect.forEach(syntheticMergeIds, mergeId => unconsolidationService.unconsolidateById(mergeId), { discard: true });
                yield* balanceRefresher.refresh(accountIds);

                return accountIds;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeReleaseService, SyncMergeReleaseService.make).pipe(
        Layer.provide([TransactionRepository.layer, TransactionConsolidationRepository.layer, UnconsolidationService.layer])
    );
}
