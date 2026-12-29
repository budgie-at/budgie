import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyString, isNumber, isString } from '@rnw-community/shared';

import { buildCloudSyncKey } from '../../engine/utils/build-cloud-sync-key.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SyncUploadRepository } from '../repository/sync-upload.repository';

import type { SyncIdentityInterface } from '../../mapping/interface/sync-identity.interface';
import type { SyncReferenceResolverInterface } from '../../mapping/interface/sync-reference-resolver.interface';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';
import type { SyncLoadedAggregateInterface } from '../interface/sync-loaded-aggregate.interface';

export class SyncAggregateLoader extends Context.Service<SyncAggregateLoader>()('@budgie/cloud-sync/SyncAggregateLoader', {
    make: Effect.gen(function* () {
        const syncUploadRepository = yield* SyncUploadRepository;

        const collectWantedReferences = (aggregates: readonly SyncLoadedAggregateInterface[]) => {
            const wanted = new Map<string, { readonly kind: SyncReferenceKindEnum; readonly ids: Set<number> }>();
            const descriptorGroups = aggregates.flatMap(({ definition, parent, children }) => [
                { descriptor: definition.parent, rows: [parent] },
                ...definition.children.map(({ descriptor }) => ({ descriptor, rows: children[descriptor.tableName] ?? [] }))
            ]);

            for (const { descriptor, rows } of descriptorGroups) {
                for (const column of descriptor.columns) {
                    const { reference } = column;

                    if (isDefined(reference)) {
                        const entry = wanted.get(reference.tableName) ?? { kind: reference.kind, ids: new Set<number>() };

                        rows.map(row => row[column.property])
                            .filter(isNumber)
                            .forEach(value => entry.ids.add(value));
                        wanted.set(reference.tableName, entry);
                    }
                }
            }

            return wanted;
        };

        const buildResolver = Effect.fn('SyncAggregateLoader.buildResolver')(function* (
            aggregates: readonly SyncLoadedAggregateInterface[]
        ) {
            const wanted = collectWantedReferences(aggregates);
            const wantedEntries = [...wanted.entries()].filter(([, { ids }]) => ids.size > 0);
            const instrumentIds = [...(wanted.get('instruments')?.ids ?? [])];
            const { referenceResults, instrumentDefinitions } = yield* Effect.all(
                {
                    referenceResults: Effect.forEach(
                        wantedEntries,
                        ([tableName, { kind, ids }]) =>
                            syncUploadRepository
                                .findReferenceIdentities(tableName, kind, [...ids])
                                .pipe(Effect.map(rows => [tableName, rows] as const)),
                        { concurrency: 'unbounded' }
                    ),
                    instrumentDefinitions: syncUploadRepository.findInstrumentDefinitions(instrumentIds)
                },
                { concurrency: 'unbounded' }
            );
            const identities = new Map<string, Map<number, SyncIdentityInterface>>();
            const naturalKeys = new Map<string, Map<number, string>>();

            for (const [tableName, rows] of referenceResults) {
                const tableIdentities = new Map<number, SyncIdentityInterface>();
                const tableNaturalKeys = new Map<number, string>();

                for (const row of rows) {
                    if (isNotEmptyString(row.syncId) && isNotEmptyString(row.syncZone)) {
                        tableIdentities.set(row.id, { syncId: row.syncId, syncZone: row.syncZone });
                    }

                    if (isNotEmptyString(row.naturalKey)) {
                        tableNaturalKeys.set(row.id, row.naturalKey);
                    }
                }

                identities.set(tableName, tableIdentities);
                naturalKeys.set(tableName, tableNaturalKeys);
            }

            return {
                findInstrumentDefinition: localId => instrumentDefinitions.get(localId) ?? null,
                findSyncIdentity: (tableName, localId) => identities.get(tableName)?.get(localId) ?? null,
                findNaturalKey: (tableName, localId) => naturalKeys.get(tableName)?.get(localId) ?? null
            } satisfies SyncReferenceResolverInterface;
        });

        const load = Effect.fn('SyncAggregateLoader.load')(function* <T extends { readonly targetZone: string; readonly syncId: string }>(
            recordType: SyncAggregateRecordType,
            targets: readonly T[]
        ) {
            const definition = SYNC_RECORD_DEFINITIONS[recordType];
            const parentRows = yield* syncUploadRepository.findParentsByIdentities(
                definition.parent.table,
                targets.map(target => target.targetZone),
                targets.map(target => target.syncId)
            );
            const parentByKey = new Map<string, SyncRowInputType>(
                parentRows.flatMap(parent =>
                    isString(parent['syncZone']) && isString(parent['syncId'])
                        ? [[buildCloudSyncKey(parent['syncZone'], parent['syncId']), parent]]
                        : []
                )
            );
            const parentIds = [
                ...new Set(
                    targets.map(target => parentByKey.get(buildCloudSyncKey(target.targetZone, target.syncId))?.['id']).filter(isNumber)
                )
            ];
            const childrenEntries = isEmptyArray(parentIds)
                ? []
                : yield* Effect.forEach(
                      definition.children,
                      Effect.fnUntraced(function* ({ descriptor }) {
                          const linkProperty = descriptor.parentLink?.property ?? '';
                          const childRows = yield* syncUploadRepository.findChildrenByParentIds(descriptor.table, linkProperty, parentIds);
                          const byParentId = new Map<number, SyncRowInputType[]>();

                          for (const childRow of childRows) {
                              const parentId = childRow[linkProperty];

                              if (isNumber(parentId)) {
                                  const existing = byParentId.get(parentId);

                                  if (isDefined(existing)) {
                                      existing.push(childRow);
                                  } else {
                                      byParentId.set(parentId, [childRow]);
                                  }
                              }
                          }

                          return [descriptor.tableName, byParentId] as const;
                      }),
                      { concurrency: 'unbounded' }
                  );
            const childrenByTable = new Map(childrenEntries);

            return targets.map(target => {
                const parent = parentByKey.get(buildCloudSyncKey(target.targetZone, target.syncId));
                const parentId = parent?.['id'];

                if (!isDefined(parent) || !isNumber(parentId)) {
                    return [target, null] as const;
                }

                const children = Object.fromEntries(
                    definition.children.map(({ descriptor }) => [
                        descriptor.tableName,
                        childrenByTable.get(descriptor.tableName)?.get(parentId) ?? []
                    ])
                );

                return [target, { recordType, definition, parent, children } satisfies SyncLoadedAggregateInterface] as const;
            });
        });

        return { load, buildResolver };
    })
}) {
    static readonly layer = Layer.effect(SyncAggregateLoader, SyncAggregateLoader.make).pipe(Layer.provide(SyncUploadRepository.layer));
}
