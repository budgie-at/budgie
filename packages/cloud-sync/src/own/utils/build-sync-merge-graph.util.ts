import { TransactionConsolidationTypeEnum } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';

import { isDefined, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { SYNC_UNIT } from '../constant/sync-unit.constant';

import { getMergeParent } from './get-merge-parent.util';
import { isLaterSyncStamp } from './is-later-sync-stamp.util';
import { isSyncDocGone } from './is-sync-doc-gone.util';
import { listMergeSources } from './list-merge-sources.util';

import type { SyncDocType } from '../type/sync-doc.type';

export const buildSyncMergeGraph = (docs: ReadonlyMap<string, SyncDocType>) => {
    const pointing = new Map<string, readonly string[]>();

    for (const [syncId, doc] of docs) {
        const parent = getMergeParent(doc);

        if (isDefined(parent)) {
            pointing.set(parent, [...(pointing.get(parent) ?? []), syncId]);
        }
    }

    const isReal = (syncId: string, path: readonly string[] = []): boolean => {
        const doc = docs.get(syncId);

        return (
            isDefined(doc?.[SYNC_UNIT.CORE]) &&
            !isSyncDocGone(doc) &&
            !path.includes(syncId) &&
            listMergeSources(doc).every(source => getMergeParent(docs.get(source)) === syncId && isReal(source, [...path, syncId]))
        );
    };

    const isRefund = (syncId: string): boolean =>
        docs.get(syncId)?.[SYNC_UNIT.INTO]?.[0]['consolidationType'] === TransactionConsolidationTypeEnum.REFUND;

    const findAcceptingParent = (syncId: string): string | null => {
        const parent = getMergeParent(docs.get(syncId));

        if (!isDefined(parent) || !isReal(syncId) || !isReal(parent)) {
            return null;
        }

        const listed = listMergeSources(docs.get(parent));

        return isEmptyArray(listed) || listed.includes(syncId) ? parent : null;
    };

    const isFirstOfCycle = (syncId: string): boolean => {
        const path = [syncId];
        let next = findAcceptingParent(syncId);

        while (isDefined(next) && !path.includes(next)) {
            path.push(next);
            next = findAcceptingParent(next);
        }

        return next === syncId && path.every(each => syncId <= each);
    };

    const findParent = (syncId: string): string | null => {
        const parent = findAcceptingParent(syncId);

        if (!isDefined(parent)) {
            return null;
        }

        const isRefused = isRefund(syncId)
            ? isDefined(findAcceptingParent(parent)) ||
              (pointing.get(parent) ?? []).some(other => !isRefund(other) && findAcceptingParent(other) === parent)
            : isFirstOfCycle(syncId);

        return isRefused ? null : parent;
    };

    const listSources = (syncId: string): readonly string[] =>
        Arr.sort(
            (pointing.get(syncId) ?? []).filter(source => findParent(source) === syncId),
            Order.String
        );

    const findType = (syncId: string): string | null => {
        const [first, ...others] = listSources(syncId)
            .map(source => docs.get(source)?.[SYNC_UNIT.INTO])
            .filter(isDefined);
        const latest = others.reduce((cell, other) => (isLaterSyncStamp(other[1], cell[1]) ? other : cell), first);
        const type = isDefined(latest) ? latest[0]['consolidationType'] : null;

        return isNotEmptyString(type) ? type : null;
    };

    return { isReal, isRefund, findParent, listSources, findType };
};
