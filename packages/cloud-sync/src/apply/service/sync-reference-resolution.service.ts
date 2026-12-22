import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';

import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncPreResolutionInterface } from '../interface/sync-pre-resolution.interface';

export class SyncReferenceResolutionService extends Context.Service<SyncReferenceResolutionService>()(
    '@budgie/cloud-sync/SyncReferenceResolutionService',
    {
        make: Effect.gen(function* () {
            const repository = yield* SyncApplyRepository;
            const pendingRepository = yield* SyncPendingRepository;
            const transactionsTable = 'transactions';

            const findSplitHomeLocalId = Effect.fnUntraced(function* (linkId: string) {
                if (!(yield* pendingRepository.hasSplitLeg(linkId))) {
                    return null;
                }

                for (const record of yield* pendingRepository.findFamilyRecords(linkId)) {
                    const localId =
                        record.syncId === linkId ? null : yield* repository.findLocalId(transactionsTable, record.syncZone, record.syncId);

                    if (isDefined(localId)) {
                        return localId;
                    }
                }

                return null;
            });

            const resolveReference = Effect.fn('SyncReferenceResolutionService.resolveReference')(function* (
                reference: SyncRowReferenceInterface,
                zone: string,
                unitIds: ReadonlyMap<string, number>
            ) {
                if (reference.kind === SyncReferenceKindEnum.NATURAL_KEY) {
                    return reference.tableName === 'instruments'
                        ? yield* repository.resolveInstrument(reference.key, reference.instrumentDefinition)
                        : yield* repository.findNaturalKeyId(
                              reference.tableName,
                              SYNC_NATURAL_KEY_PROPERTIES[reference.tableName],
                              reference.key
                          );
                }

                const localId =
                    unitIds.get(getSyncRowKey(reference.tableName, reference.key)) ??
                    (yield* repository.findLocalId(reference.tableName, zone, reference.key));

                return localId ?? (reference.tableName === transactionsTable ? yield* findSplitHomeLocalId(reference.key) : null);
            });

            const collectWantedReferences = (rows: readonly SyncRowInterface[], unitKeys: ReadonlySet<string>) => {
                const syncIdsByTable = new Map<string, Set<string>>();
                const naturalKeysByTable = new Map<string, Set<string>>();
                const instrumentCodes = new Set<string>();

                for (const row of rows) {
                    for (const reference of row.references) {
                        if (reference.kind === SyncReferenceKindEnum.NATURAL_KEY) {
                            if (reference.tableName === 'instruments') {
                                instrumentCodes.add(reference.key);
                            } else {
                                const keys = naturalKeysByTable.get(reference.tableName) ?? new Set<string>();
                                keys.add(reference.key);
                                naturalKeysByTable.set(reference.tableName, keys);
                            }
                        } else if (!unitKeys.has(getSyncRowKey(reference.tableName, reference.key))) {
                            const ids = syncIdsByTable.get(reference.tableName) ?? new Set<string>();
                            ids.add(reference.key);
                            syncIdsByTable.set(reference.tableName, ids);
                        }
                    }
                }

                return { syncIdsByTable, naturalKeysByTable, instrumentCodes };
            };

            const loadPreResolvedMaps = Effect.fnUntraced(function* (rows: readonly SyncRowInterface[], unitKeys: ReadonlySet<string>) {
                const { syncIdsByTable, naturalKeysByTable, instrumentCodes } = collectWantedReferences(rows, unitKeys);
                const { syncEntries, naturalEntries, instrumentRows } = yield* Effect.all(
                    {
                        syncEntries: Effect.forEach(
                            [...syncIdsByTable.entries()],
                            ([tableName, ids]) =>
                                repository
                                    .findLocalIdsBySyncIds(tableName, [...ids])
                                    .pipe(Effect.map(found => [tableName, found] as const)),
                            { concurrency: 'unbounded' }
                        ),
                        naturalEntries: Effect.forEach(
                            [...naturalKeysByTable.entries()],
                            ([tableName, keys]) =>
                                repository
                                    .findNaturalKeyIds(tableName, SYNC_NATURAL_KEY_PROPERTIES[tableName], [...keys])
                                    .pipe(Effect.map(found => [tableName, found] as const)),
                            { concurrency: 'unbounded' }
                        ),
                        instrumentRows: repository.findInstrumentIdsByCodes([...instrumentCodes])
                    },
                    { concurrency: 'unbounded' }
                );

                const syncZoneIdByTable = new Map<string, Map<string, number>>();
                const syncFallbackIdByTable = new Map<string, Map<string, number>>();

                for (const [tableName, found] of syncEntries) {
                    const byZone = new Map<string, number>();
                    const byFallback = new Map<string, number>();

                    for (const item of found) {
                        const zoneKey = `${item.syncZone}|${item.syncId}`;

                        if (!byZone.has(zoneKey)) {
                            byZone.set(zoneKey, item.localId);
                        }

                        if (!byFallback.has(item.syncId)) {
                            byFallback.set(item.syncId, item.localId);
                        }
                    }

                    syncZoneIdByTable.set(tableName, byZone);
                    syncFallbackIdByTable.set(tableName, byFallback);
                }

                const naturalIdByTable = new Map<string, Map<string, number>>();

                for (const [tableName, found] of naturalEntries) {
                    const byKey = new Map<string, number>();

                    for (const item of found) {
                        if (!byKey.has(item.key)) {
                            byKey.set(item.key, item.localId);
                        }
                    }

                    naturalIdByTable.set(tableName, byKey);
                }

                const instrumentIdByCode = new Map(instrumentRows.map(item => [item.code, item.localId]));

                return { syncZoneIdByTable, syncFallbackIdByTable, naturalIdByTable, instrumentIdByCode };
            });

            const preResolveRows = Effect.fn('SyncReferenceResolutionService.preResolveRows')(function* (
                rows: readonly SyncRowInterface[],
                unitKeys: ReadonlySet<string>
            ) {
                const { syncZoneIdByTable, syncFallbackIdByTable, naturalIdByTable, instrumentIdByCode } = yield* loadPreResolvedMaps(
                    rows,
                    unitKeys
                );
                const splitHomeCache = new Map<string, number | null>();
                const resolutions = new Map<SyncRowInterface, ReadonlyMap<string, number>>();
                let missingTransaction: SyncRowReferenceInterface | null = null;

                const resolveOne = Effect.fnUntraced(function* (reference: SyncRowReferenceInterface, zone: string) {
                    if (reference.kind === SyncReferenceKindEnum.NATURAL_KEY) {
                        if (reference.tableName === 'instruments') {
                            const existing = instrumentIdByCode.get(reference.key);

                            if (isDefined(existing)) {
                                return existing;
                            }

                            const resolved = yield* repository.resolveInstrument(reference.key, reference.instrumentDefinition);

                            if (isDefined(resolved)) {
                                instrumentIdByCode.set(reference.key, resolved);
                            }

                            return resolved;
                        }

                        return naturalIdByTable.get(reference.tableName)?.get(reference.key) ?? null;
                    }

                    const directId =
                        syncZoneIdByTable.get(reference.tableName)?.get(`${zone}|${reference.key}`) ??
                        syncFallbackIdByTable.get(reference.tableName)?.get(reference.key) ??
                        null;

                    if (isDefined(directId) || reference.tableName !== transactionsTable) {
                        return directId;
                    }

                    if (splitHomeCache.has(reference.key)) {
                        return splitHomeCache.get(reference.key) ?? null;
                    }

                    const splitHomeId = yield* findSplitHomeLocalId(reference.key);
                    splitHomeCache.set(reference.key, splitHomeId);

                    return splitHomeId;
                });

                for (const row of rows) {
                    const rowResolutions = new Map<string, number>();

                    for (const reference of row.references) {
                        const isInUnit =
                            reference.kind === SyncReferenceKindEnum.SYNC_ID &&
                            unitKeys.has(getSyncRowKey(reference.tableName, reference.key));

                        if (!isInUnit) {
                            const localId = yield* resolveOne(reference, row.syncZone);

                            if (isDefined(localId)) {
                                rowResolutions.set(reference.column, localId);
                            } else if (reference.kind === SyncReferenceKindEnum.SYNC_ID && reference.tableName === transactionsTable) {
                                missingTransaction ??= reference.column === 'originalTransactionId' ? null : reference;
                            } else {
                                return { missing: reference, resolutions } satisfies SyncPreResolutionInterface;
                            }
                        }
                    }

                    resolutions.set(row, rowResolutions);
                }

                return { missing: missingTransaction, resolutions } satisfies SyncPreResolutionInterface;
            });

            return { resolveReference, preResolveRows };
        })
    }
) {
    static readonly layer = Layer.effect(SyncReferenceResolutionService, SyncReferenceResolutionService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncPendingRepository.layer])
    );
}
