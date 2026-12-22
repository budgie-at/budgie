import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';

import { isDefined, isString } from '@rnw-community/shared';

import { joinSplitTransactions } from '../../mapping/utils/join-split-transactions.util';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { getSyncItemKey } from '../utils/get-sync-item-key.util';
import { toStoredSyncApplyItem } from '../utils/to-stored-sync-apply-item.util';

import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';

export class SyncApplyUnitBuilderService extends Context.Service<SyncApplyUnitBuilderService>()(
    '@budgie/cloud-sync/SyncApplyUnitBuilderService',
    {
        make: Effect.gen(function* () {
            const repository = yield* SyncPendingRepository;

            const loadFamilyItems = Effect.fnUntraced(function* (linkId: string, incoming: readonly SyncApplyItemInterface[]) {
                const incomingKeys = new Set(incoming.map(getSyncItemKey));
                const familyRecords = yield* repository.findFamilyRecords(linkId);
                const latestByKey = new Map<string, (typeof familyRecords)[number]>();

                for (const record of familyRecords) {
                    const key = `${record.syncZone}|${record.syncId}`;
                    const existing = latestByKey.get(key);

                    if (!incomingKeys.has(key) && isString(record.payload) && (!isDefined(existing) || record.isPending === 1)) {
                        latestByKey.set(key, record);
                    }
                }

                const counterparts: SyncApplyItemInterface[] = [];

                for (const record of latestByKey.values()) {
                    if (isString(record.payload)) {
                        const counterpart = yield* Effect.result(toStoredSyncApplyItem(record.payload, record.systemFields));

                        if (Result.isSuccess(counterpart)) {
                            counterparts.push(counterpart.success);
                        }
                    }
                }

                return [...incoming, ...counterparts];
            });

            const build = Effect.fn('SyncApplyUnitBuilderService.build')(function* (items: readonly SyncApplyItemInterface[]) {
                const isSplit = (item: SyncApplyItemInterface): boolean =>
                    item.decoded.recordType === SyncRecordTypeEnum.TRANSACTION_LEG || isDefined(item.decoded.linkId);
                const units: SyncApplyUnitInterface[] = items
                    .filter(item => !isSplit(item))
                    .map(item => ({
                        incoming: [item],
                        sources: [item],
                        decoded: item.decoded,
                        movedTo: item.movedTo,
                        movedFrom: item.movedFrom
                    }));
                const incomplete: SyncApplyItemInterface[] = [];
                const linkIds = new Set(
                    items
                        .filter(isSplit)
                        .map(({ decoded }) => decoded.linkId)
                        .filter(isDefined)
                );

                for (const linkId of linkIds) {
                    const incoming = items.filter(({ decoded }) => decoded.linkId === linkId);
                    const family = yield* loadFamilyItems(linkId, incoming);
                    const [home] = joinSplitTransactions(family.map(({ decoded }) => decoded)).joined;

                    if (isDefined(home)) {
                        units.push({ incoming, sources: family, decoded: home, movedTo: null, movedFrom: null });
                    } else if (family.some(({ decoded }) => decoded.recordType === SyncRecordTypeEnum.TRANSACTION)) {
                        incomplete.push(...incoming);
                    } else {
                        for (const item of incoming) {
                            units.push({
                                incoming: [item],
                                sources: [item],
                                decoded: { ...item.decoded, recordType: SyncRecordTypeEnum.TRANSACTION, linkId: null, legCount: 0 },
                                movedTo: null,
                                movedFrom: null
                            });
                        }
                    }
                }

                return { units, incomplete };
            });

            return { build };
        })
    }
) {
    static readonly layer = Layer.effect(SyncApplyUnitBuilderService, SyncApplyUnitBuilderService.make).pipe(
        Layer.provide(SyncPendingRepository.layer)
    );
}
