import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNumber } from '@rnw-community/shared';

import { SYNC_LOST_MERGE_ID } from '../constant/sync-lost-merge-id.constant';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { decideMergeParent } from '../utils/decide-merge-parent.util';

import type { SyncMergeParentContextInterface } from '../interface/sync-merge-parent-context.interface';
import type { SyncCellType } from '../type/sync-cell.type';

export class SyncMergeParentService extends Context.Service<SyncMergeParentService>()('@budgie/cloud-sync/SyncMergeParentService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncMergeRepository;
        const parentProperty: string = 'consolidationParentTransactionId';
        const sideOf = (cells: Readonly<Record<string, SyncCellType>> | null) => ({
            parent: isDefined(cells) && !(parentProperty in cells) ? SYNC_LOST_MERGE_ID : (cells?.[parentProperty] ?? null),
            isMarked: cells?.['refundAutoPairDisabled'] === 1
        });

        const resolveType = Effect.fnUntraced(function* (
            transactionLocalId: number,
            merged: Readonly<Record<string, SyncCellType>>,
            { base, local, server }: SyncMergeParentContextInterface
        ) {
            const { consolidationType: localType } = local;
            const { consolidationType: serverType } = server;

            if (isDefined(localType) && !isDefined(serverType)) {
                return { ...merged, consolidationType: (yield* repository.hasSources(transactionLocalId)) ? localType : null };
            }

            return isDefined(serverType) && !isDefined(localType) && base?.['consolidationType'] !== serverType
                ? { ...merged, consolidationType: serverType }
                : merged;
        });

        return {
            resolve: Effect.fn('SyncMergeParentService.resolve')(function* (
                transactionLocalId: number,
                merged: Readonly<Record<string, SyncCellType>>,
                context: SyncMergeParentContextInterface
            ) {
                const { base, local, server, isLocalChanged, isMergeLost, isMergeNamed, source } = context;
                const serverSide = sideOf(server);
                const parent = decideMergeParent({
                    base: sideOf(base),
                    local: sideOf(local),
                    server: isMergeLost ? { ...serverSide, parent: SYNC_LOST_MERGE_ID } : serverSide,
                    isLocalChanged,
                    isLocalUndone: source?.isUndone === 1,
                    isDeleted: isDefined(merged['deletedAt'])
                });
                const isKeptHere = isLocalChanged && parent === local[parentProperty];
                const isStillQueued = isDefined(parent) ? parent !== server[parentProperty] : isMergeNamed && source?.isUndone === 1;

                return {
                    cells: yield* resolveType(transactionLocalId, { ...merged, [parentProperty]: parent }, context),
                    isParentKept: isKeptHere && isStillQueued,
                    leftMergeIds: [local, server]
                        .map(cells => cells[parentProperty])
                        .filter(isNumber)
                        .filter(mergeId => mergeId !== parent)
                };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeParentService, SyncMergeParentService.make).pipe(
        Layer.provide(SyncMergeRepository.layer)
    );
}
