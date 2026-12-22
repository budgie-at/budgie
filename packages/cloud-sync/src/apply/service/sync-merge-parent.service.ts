import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNumber } from '@rnw-community/shared';

import { SYNC_LOST_MERGE_ID } from '../constant/sync-lost-merge-id.constant';
import { decideMergeParent } from '../utils/decide-merge-parent.util';

import type { SyncMergeParentContextInterface } from '../interface/sync-merge-parent-context.interface';
import type { SyncCellType } from '../type/sync-cell.type';

export class SyncMergeParentService extends Context.Service<SyncMergeParentService>()('@budgie/cloud-sync/SyncMergeParentService', {
    make: Effect.sync(() => {
        const parentProperty: string = 'consolidationParentTransactionId';
        const sideOf = (cells: Readonly<Record<string, SyncCellType>> | null) => ({
            parent: isDefined(cells) && !(parentProperty in cells) ? SYNC_LOST_MERGE_ID : (cells?.[parentProperty] ?? null),
            isMarked: cells?.['refundAutoPairDisabled'] === 1
        });

        return {
            resolve: (merged: Readonly<Record<string, SyncCellType>>, context: SyncMergeParentContextInterface) => {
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
                    cells: { ...merged, [parentProperty]: parent },
                    isParentKept: isKeptHere && isStillQueued,
                    leftMergeIds: [local, server]
                        .map(cells => cells[parentProperty])
                        .filter(isNumber)
                        .filter(mergeId => mergeId !== parent)
                };
            }
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeParentService, SyncMergeParentService.make);
}
