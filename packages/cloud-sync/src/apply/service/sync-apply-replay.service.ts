import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isString } from '@rnw-community/shared';

import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { getSyncItemKey } from '../utils/get-sync-item-key.util';

import { SyncReferenceResolutionService } from './sync-reference-resolution.service';

import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyTracker } from '../utils/sync-apply-tracker.util';

export class SyncApplyReplayService extends Context.Service<SyncApplyReplayService>()('@budgie/cloud-sync/SyncApplyReplayService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const resolutionService = yield* SyncReferenceResolutionService;

        return {
            track: Effect.fn('SyncApplyReplayService.track')(function* (
                items: readonly SyncApplyItemInterface[],
                tracker: SyncApplyTracker
            ) {
                const ofType = (...recordTypes: readonly SyncRecordTypeEnum[]) =>
                    items.filter(({ decoded }) => recordTypes.includes(decoded.recordType));
                const findLocalIds = (tableName: string, matched: readonly SyncApplyItemInterface[]) =>
                    repository
                        .findLocalIdsBySyncIds(
                            tableName,
                            matched.map(({ decoded }) => decoded.recordName)
                        )
                        .pipe(Effect.map(rows => new Map(rows.map(row => [`${row.syncZone}|${row.syncId}`, row.localId]))));
                const accounts = ofType(SyncRecordTypeEnum.ACCOUNT);
                const transactions = ofType(SyncRecordTypeEnum.TRANSACTION, SyncRecordTypeEnum.TRANSACTION_LEG);
                const accountIds = yield* findLocalIds('accounts', accounts);
                const transactionIds = yield* findLocalIds('transactions', transactions);
                const homeKeys = new Map(
                    ofType(SyncRecordTypeEnum.TRANSACTION).map(item => [item.decoded.linkId, getSyncItemKey(item)] as const)
                );
                const replayedIds = new Set<number>();

                for (const item of transactions) {
                    const { recordType, zone, linkId } = item.decoded;
                    const isLeg = recordType === SyncRecordTypeEnum.TRANSACTION_LEG;
                    const homeKey = isLeg ? homeKeys.get(linkId) : null;
                    const localId =
                        transactionIds.get(getSyncItemKey(item)) ??
                        transactionIds.get(homeKey ?? '') ??
                        (isLeg && isString(linkId)
                            ? yield* resolutionService.resolveReference(
                                  { column: '', tableName: 'transactions', kind: SyncReferenceKindEnum.SYNC_ID, key: linkId },
                                  zone,
                                  new Map()
                              )
                            : null);

                    if (isDefined(localId)) {
                        replayedIds.add(localId);
                    }
                }

                const rows = yield* repository.findTransactionAccounts([...replayedIds]);

                tracker.replay(
                    rows.map(({ syncId }) => syncId),
                    [...accounts.map(item => accountIds.get(getSyncItemKey(item))), ...rows.map(({ accountId }) => accountId)].filter(
                        isDefined
                    )
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyReplayService, SyncApplyReplayService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncReferenceResolutionService.layer])
    );
}
