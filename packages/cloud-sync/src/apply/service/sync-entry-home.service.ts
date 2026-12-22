import { UnconsolidationService } from '@budgie/consolidation';
import { isPreExistingCanonical, SyncOutboxOperationEnum, SyncRecordTypeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SyncEntryHomeRepository } from '../repository/sync-entry-home.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';

export class SyncEntryHomeService extends Context.Service<SyncEntryHomeService>()('@budgie/cloud-sync/SyncEntryHomeService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncEntryHomeRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const unconsolidationService = yield* UnconsolidationService;

        const parentColumn = 'consolidation_parent_transaction_id';

        const endMerges = Effect.fnUntraced(function* (leftIds: readonly number[]) {
            const states = yield* mergeRepository.findStates(leftIds);
            const endedIds: number[] = [];
            const clearedIds: number[] = [];

            for (const state of states.filter(
                ({ consolidationType, deletedAt }) => isDefined(consolidationType) && !isDefined(deletedAt)
            )) {
                if (!isPreExistingCanonical(state)) {
                    endedIds.push(state.id);
                } else if (state.sourceCount === 0) {
                    if (state.isRecordUnmerged === 1) {
                        clearedIds.push(state.id);
                    } else {
                        endedIds.push(state.id);
                    }
                }
            }

            if (isEmptyArray(endedIds)) {
                return { accountIds: [], clearedIds };
            }

            const orderedIds = yield* mergeRepository.withOuterMerges(endedIds);
            const leftIdSet = new Set(leftIds);
            const positions = new Map(orderedIds.map((id, position) => [id, position]));
            const ended = (yield* mergeRepository.findStates(orderedIds))
                .filter(state => leftIdSet.has(state.id) || !isPreExistingCanonical(state))
                .sort((left, right) => (positions.get(left.id) ?? 0) - (positions.get(right.id) ?? 0));
            const accountIds = yield* unconsolidationService.collectAffectedAccountIds(orderedIds);
            const sources = yield* mergeRepository.findSourceIds(ended.map(({ id }) => id));

            yield* Effect.forEach(ended, ({ id }) => unconsolidationService.unconsolidateById(id), { discard: true });
            yield* pendingRepository.removePendingBatch(ended);

            yield* mergeRepository.forgetChange(parentColumn, sources);
            yield* mergeRepository.forgetChange(
                'transaction_entries',
                sources.filter(({ isEdited }) => isEdited === 0)
            );

            return { accountIds, clearedIds };
        });

        return {
            release: Effect.fn('SyncEntryHomeService.release')(function* (id: number) {
                const outerIds = (yield* mergeRepository.withOuterMerges([id])).filter(outerId => outerId !== id);
                const sources = yield* mergeRepository.findSourceIds([id]);

                yield* mergeRepository.forgetChange(parentColumn, sources);
                yield* unconsolidationService.returnEntries(id);
                yield* repository.deleteCopiesOf(id);

                return { outerIds, sourceIds: sources.map(source => source.id) };
            }),
            endMerges,
            settle: Effect.fn('SyncEntryHomeService.settle')(function* (touchedIds: readonly number[], clearedIds: readonly number[]) {
                const ids = yield* repository.expand(touchedIds);

                if (isEmptyArray(ids)) {
                    return [];
                }

                const before = yield* repository.findAccountIds(ids);

                yield* repository.clearTypes(clearedIds);
                yield* repository.restoreTypes(ids);
                const danglingIds = yield* repository.clearDanglingParents(ids);

                yield* mergeRepository.forgetChange(parentColumn, danglingIds);
                yield* repository.moveHome(ids);

                const after = yield* repository.findAccountIds(ids);
                const parentIds = (yield* mergeRepository.findStates(ids)).map(({ parentId }) => parentId).filter(isDefined);
                const stale = yield* repository.findStaleHomes([...new Set([...ids, ...parentIds])]);

                for (const { syncZone, syncId } of stale) {
                    yield* outboxRepository.enqueue({
                        recordType: SyncRecordTypeEnum.TRANSACTION,
                        syncZone,
                        syncId,
                        operation: SyncOutboxOperationEnum.SAVE,
                        changedColumns: '[]'
                    });
                }

                return [...new Set([...before, ...after])];
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncEntryHomeService, SyncEntryHomeService.make).pipe(
        Layer.provide([
            SyncEntryHomeRepository.layer,
            SyncMergeRepository.layer,
            SyncPendingRepository.layer,
            SyncOutboxRepository.layer,
            UnconsolidationService.layer
        ])
    );
}
