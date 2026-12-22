import { SyncRecordTypeEnum, TransactionConsolidationTypeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { deriveTransactionLinkId } from '../../mapping/utils/derive-transaction-link-id.util';
import { SyncMergeRepository } from '../repository/sync-merge.repository';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';

export class SyncMergeClaimService extends Context.Service<SyncMergeClaimService>()('@budgie/cloud-sync/SyncMergeClaimService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncMergeRepository;
        const inPlaceTypes = new Set<unknown>([
            TransactionConsolidationTypeEnum.REFUND,
            TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE
        ]);

        return {
            isGenerated: ({ recordType, rows: [{ values }] }: DecodedSyncRecordInterface): boolean =>
                recordType === SyncRecordTypeEnum.TRANSACTION &&
                isDefined(values['consolidationType']) &&
                !isDefined(values['externalId']) &&
                !isDefined(values['externalSource']) &&
                !inPlaceTypes.has(values['consolidationType']),
            check: Effect.fn('SyncMergeClaimService.check')(function* (
                { recordName, rows }: DecodedSyncRecordInterface,
                resolutions: SyncResolutionsType,
                heldFor: (names: readonly string[]) => readonly string[]
            ) {
                const names = [recordName, deriveTransactionLinkId(recordName)];
                const claims = new Map<string, { readonly reference: SyncRowReferenceInterface; readonly sourceId: number | undefined }>();

                for (const row of rows) {
                    const reference = row.references.find(({ column }) => column === 'originalTransactionId');

                    if (isDefined(reference)) {
                        claims.set(reference.key, { reference, sourceId: resolutions.get(row)?.get('originalTransactionId') });
                    }
                }

                if (claims.size === 0) {
                    return { isRefused: false, unconfirmed: null };
                }

                const claimedIds = [...claims.values()].map(({ sourceId }) => sourceId).filter(isDefined);
                const waiting = new Set([...heldFor(names), ...(yield* repository.findWaitingFor(names))]);
                const nameSet = new Set(names);
                let unconfirmed: SyncRowReferenceInterface | null = null;
                let isRefused = false;

                for (const [key, { reference, sourceId }] of claims) {
                    const source = isDefined(sourceId) ? yield* repository.findSource(sourceId, claimedIds) : null;
                    const isLeft = isDefined(source)
                        ? source.isGone === 1 || source.isUndone === 1
                        : yield* repository.isDeletionPending(key);
                    const isConfirmed = isDefined(source?.recordParent) && nameSet.has(source.recordParent);

                    isRefused ||= isLeft;

                    if (!isLeft && !isConfirmed && !waiting.has(source?.syncId ?? key)) {
                        unconfirmed = reference;
                    }
                }

                return { isRefused, unconfirmed };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeClaimService, SyncMergeClaimService.make).pipe(Layer.provide(SyncMergeRepository.layer));
}
