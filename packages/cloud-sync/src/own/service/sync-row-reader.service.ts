import { PERSONAL_SYNC_ZONE, SyncRecordTypeEnum, TransactionConsolidationRepository, isPreExistingCanonical } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';

import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';

import { encodeSyncAggregate } from '../../mapping/utils/encode-sync-aggregate.util';
import { SyncAggregateLoader } from '../../upload/service/sync-aggregate-loader.service';

import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';
import type { SyncMergeLinkRowInterface } from '../interface/sync-merge-link-row.interface';
import type { SyncRowStateInterface } from '../interface/sync-row-state.interface';

export class SyncRowReader extends Context.Service<SyncRowReader>()('@budgie/cloud-sync/SyncRowReader', {
    make: Effect.gen(function* () {
        const aggregateLoader = yield* SyncAggregateLoader;
        const consolidationRepository = yield* TransactionConsolidationRepository;

        return {
            read: Effect.fn('SyncRowReader.read')(function* (
                recordType: SyncAggregateRecordType,
                syncIds: readonly string[],
                links: readonly SyncMergeLinkRowInterface[]
            ) {
                const rows = new Map<string, SyncRowStateInterface>();
                const unreadable: string[] = [];
                const loaded = yield* aggregateLoader.load(
                    recordType,
                    syncIds.map(syncId => ({ targetZone: PERSONAL_SYNC_ZONE, syncId }))
                );
                const linesByOwner = Arr.groupBy(
                    loaded.flatMap<SyncRowInputType>(([, aggregate]) => aggregate?.children['transaction_entries'] ?? []),
                    line => `${Number(line['originalTransactionId'] ?? line['transactionId'])}`
                );
                const aggregates = loaded
                    .map(([, aggregate]) => aggregate)
                    .filter(isDefined)
                    .map(aggregate => ({
                        ...aggregate,
                        children: {
                            ...aggregate.children,
                            ...(recordType === SyncRecordTypeEnum.TRANSACTION && {
                                transaction_entries: linesByOwner[`${Number(aggregate.parent['id'])}`] ?? []
                            })
                        }
                    }));
                const resolver = yield* aggregateLoader.buildResolver(aggregates);
                const linksByParent = Arr.groupBy(links, ({ parent }) => parent);
                const linksBySource = new Map(links.map(link => [link.source, link]));

                for (const aggregate of aggregates) {
                    const { syncId } = aggregate.parent;
                    const encoded = encodeSyncAggregate(aggregate, resolver);

                    if (isString(syncId) && Result.isSuccess(encoded)) {
                        const sources = linksByParent[syncId] ?? [];
                        const isFold =
                            sources.some(isPreExistingCanonical) ||
                            (isNotEmptyArray(sources) &&
                                (yield* consolidationRepository.isRetypedTransfer(Number(aggregate.parent['id']))));

                        rows.set(syncId, {
                            fields: encoded.success[0].encryptedFields,
                            type: linksBySource.get(syncId)?.consolidationType ?? null,
                            sources: sources.map(({ source }) => source),
                            isFold
                        });
                    } else if (isString(syncId)) {
                        unreadable.push(syncId);
                    }
                }

                return { rows, unreadable };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncRowReader, SyncRowReader.make).pipe(
        Layer.provide([SyncAggregateLoader.layer, TransactionConsolidationRepository.layer])
    );
}
