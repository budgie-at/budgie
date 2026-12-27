import { CategoryRepository, TagRepository, TransactionEntryBaseValuationRepository } from '@budgie/contracts';
import { getTableColumns } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNumber } from '@rnw-community/shared';

import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SYNC_ADD_ONLY_CHILD_TABLES } from '../constant/sync-add-only-child-tables.constant';
import { SYNC_AUTHORSHIP_COLUMNS } from '../constant/sync-authorship-columns.constant';
import { SYNC_CHILD_NATURAL_KEYS } from '../constant/sync-child-natural-keys.constant';
import { SYNC_INSERT_PLACEHOLDERS } from '../constant/sync-insert-placeholders.constant';
import { SYNC_SEARCH_TITLE_TABLES, SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { diffSyncCells } from '../utils/diff-sync-cells.util';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { isSameEntryContent } from '../utils/is-same-entry-content.util';
import { mergeSyncRow } from '../utils/merge-sync-row.util';
import { normalizeSyncCell } from '../utils/normalize-sync-cell.util';
import { readSyncReferenceId } from '../utils/read-sync-reference-id.util';
import { toLocalCells } from '../utils/to-local-cells.util';
import { toServerCells } from '../utils/to-server-cells.util';

import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncTableDescriptorInterface } from '../../mapping/interface/sync-table-descriptor.interface';
import type { ChildSyncContextInterface } from '../interface/child-sync-context.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncPreResolutionInterface } from '../interface/sync-pre-resolution.interface';
import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

export class SyncChildApplyService extends Context.Service<SyncChildApplyService>()('@budgie/cloud-sync/SyncChildApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const categoryRepository = yield* CategoryRepository;
        const tagRepository = yield* TagRepository;
        const transactionEntryBaseValuationRepository = yield* TransactionEntryBaseValuationRepository;
        const entriesTable = 'transaction_entries';
        const transactionsTable = 'transactions';
        const tagsTable = 'transaction_tags';
        const conditionsTable = 'rule_conditions';
        const baseValuationProperties = ['baseInstrumentId', 'baseExchangeRate', 'baseAmount'];
        const tableColumnsCache = new WeakMap<SQLiteTable, ReturnType<typeof getTableColumns>>();

        const getCachedTableColumns = (table: SQLiteTable) => {
            const cached = tableColumnsCache.get(table);

            if (isDefined(cached)) {
                return cached;
            }

            const columns = getTableColumns(table);
            tableColumnsCache.set(table, columns);

            return columns;
        };

        const buildSyncInsertColumns = (
            descriptor: SyncTableDescriptorInterface,
            row: SyncRowInterface,
            resolutions: SyncResolutionsType,
            unitIds: ReadonlyMap<string, number>
        ): Record<string, SyncCellType> => ({
            sync_id: row.syncId,
            sync_zone: row.syncZone,
            ...SYNC_INSERT_PLACEHOLDERS[row.tableName]?.(row.syncId),
            ...Object.fromEntries(
                Object.entries(row.values).map(([property, value]) => [getSyncColumnName(descriptor, property), normalizeSyncCell(value)])
            ),
            ...Object.fromEntries(
                row.references.map(reference => [
                    getSyncColumnName(descriptor, reference.column),
                    readSyncReferenceId(row, reference.column, resolutions, unitIds)
                ])
            )
        });

        const identityOf = (localRow: SyncLocalRowInterface): string => `${String(localRow['sync_zone'])}|${String(localRow['sync_id'])}`;

        const passThrough = (_: Readonly<Record<string, SyncCellType>>, server: Readonly<Record<string, SyncCellType>>) => server;

        const buildBaseValuationGuard = Effect.fnUntraced(function* (
            tableName: string,
            localRows: readonly SyncLocalRowInterface[],
            isParentTimingUnchanged: boolean
        ) {
            const accountIds = localRows.map(row => row['account_id']).filter(isNumber);

            if (tableName !== entriesTable || !isParentTimingUnchanged || !isNotEmptyArray(accountIds)) {
                return passThrough;
            }

            const marketPricedAccountIdList = yield* transactionEntryBaseValuationRepository.findMarketPricedAccountIds(accountIds);
            const marketPricedAccountIds = new Set(marketPricedAccountIdList);

            return (local: Readonly<Record<string, SyncCellType>>, server: Readonly<Record<string, SyncCellType>>) => {
                const { accountId } = local;
                const isLedgerUnchanged =
                    isNumber(accountId) &&
                    marketPricedAccountIds.has(accountId) &&
                    server['accountId'] === accountId &&
                    server['amount'] === local['amount'];

                return isLedgerUnchanged
                    ? {
                          ...server,
                          ...Object.fromEntries(baseValuationProperties.map(property => [property, local[property] ?? null]))
                      }
                    : server;
            };
        });

        const findSplitHomeLocalId = Effect.fnUntraced(function* (linkId: string) {
            if (!(yield* repository.hasSplitLeg(linkId))) {
                return null;
            }

            for (const record of yield* repository.findFamilyRecords(linkId)) {
                const localId =
                    record.syncId === linkId ? null : yield* repository.findLocalId(transactionsTable, record.syncZone, record.syncId);

                if (isDefined(localId)) {
                    return localId;
                }
            }

            return null;
        });

        const resolveReference = Effect.fn('SyncChildApplyService.resolveReference')(function* (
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
                            repository.findLocalIdsBySyncIds(tableName, [...ids]).pipe(Effect.map(found => [tableName, found] as const)),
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

        const preResolveRows = Effect.fn('SyncChildApplyService.preResolveRows')(function* (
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
                        reference.kind === SyncReferenceKindEnum.SYNC_ID && unitKeys.has(getSyncRowKey(reference.tableName, reference.key));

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

        const toBaseCells = Effect.fn('SyncChildApplyService.toBaseCells')(function* (
            descriptor: SyncTableDescriptorInterface,
            row: SyncRowInterface,
            unitIds: ReadonlyMap<string, number>
        ) {
            const cells: Record<string, SyncCellType> = {};
            const tableColumns = getCachedTableColumns(descriptor.table);

            for (const column of descriptor.columns) {
                if (isDefined(column.reference)) {
                    const reference = row.references.find(candidate => candidate.column === column.property);
                    const localId = isDefined(reference) ? yield* resolveReference(reference, row.syncZone, unitIds) : null;

                    if (isDefined(localId) || !isDefined(reference)) {
                        cells[column.property] = localId;
                    }
                } else if (column.property in row.values) {
                    cells[column.property] = normalizeSyncCell(row.values[column.property]);
                } else if (!column.isNullable) {
                    cells[column.property] = normalizeSyncCell(tableColumns[column.property]?.default);
                }
            }

            return cells;
        });

        const insertRow = Effect.fn('SyncChildApplyService.insertRow')(function* (
            row: SyncRowInterface,
            resolutions: SyncResolutionsType,
            unitIds: Map<string, number>
        ) {
            const descriptor = SYNC_TABLE_DESCRIPTORS[row.tableName];
            const columns = buildSyncInsertColumns(descriptor, row, resolutions, unitIds);
            const movedChild = isDefined(descriptor.parentLink) ? yield* repository.findRow(row.tableName, row.syncZone, row.syncId) : null;

            if (isDefined(movedChild)) {
                yield* repository.updateRow(row.tableName, movedChild.localRowId, columns);
                unitIds.set(getSyncRowKey(row.tableName, row.syncId), movedChild.localRowId);

                return movedChild.localRowId;
            }

            const localId = yield* repository.insertRow(row.tableName, columns);

            unitIds.set(getSyncRowKey(row.tableName, row.syncId), localId);

            if (SYNC_SEARCH_TITLE_TABLES.has(row.tableName)) {
                yield* repository.refreshSearchTitle(row.tableName, localId);
            }

            return localId;
        });

        const findAdoptedLocal = Effect.fnUntraced(function* (
            { tableName, syncZone, syncId }: SyncRowInterface,
            serverCells: Readonly<Record<string, SyncCellType>>,
            candidates: readonly SyncLocalRowInterface[]
        ) {
            const naturalKeys = SYNC_CHILD_NATURAL_KEYS[tableName] ?? [];

            if (isEmptyArray(naturalKeys)) {
                return null;
            }

            const sameRow = yield* repository.findRow(tableName, syncZone, syncId);

            if (isDefined(sameRow)) {
                return null;
            }

            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const findByCells = (cells: Readonly<Record<string, SyncCellType>>) =>
                candidates.find(candidate =>
                    naturalKeys.every(property => toLocalCells(descriptor, candidate)[property] === cells[property])
                ) ?? null;
            const adopted = findByCells(serverCells);
            const property = naturalKeys.includes('categoryId') ? 'categoryId' : 'tagId';
            const labelId = serverCells[property];

            if (isDefined(adopted) || !naturalKeys.includes(property) || !isNumber(labelId)) {
                return adopted;
            }

            const copyId = yield* (property === 'categoryId' ? categoryRepository : tagRepository).findCopyId(labelId);

            return isDefined(copyId) ? findByCells({ ...serverCells, [property]: copyId }) : null;
        });

        const keepPrimaryTag = Effect.fnUntraced(function* (
            tags: readonly SyncLocalRowInterface[],
            oldRows: readonly SyncLocalRowInterface[],
            serverRows: readonly SyncRowInterface[]
        ) {
            const oldPrimaryIds = [
                ...serverRows.filter(({ values }) => normalizeSyncCell(values['isPrimary']) === 1).map(({ syncId }) => syncId),
                ...oldRows.filter(row => row['is_primary'] === 1).map(row => row['sync_id'])
            ];
            const primary =
                oldPrimaryIds.map(syncId => tags.find(tag => tag['sync_id'] === syncId)).find(isDefined) ??
                (isNotEmptyArray(oldPrimaryIds) ? tags.at(0) : null);

            if (isDefined(primary) && !tags.some(tag => tag['is_primary'] === 1)) {
                yield* repository.updateRow(tagsTable, primary.localRowId, { is_primary: 1 });
            }
        });

        const syncRows = Effect.fn('SyncChildApplyService.syncRows')(function* (
            tableName: string,
            serverRows: readonly SyncRowInterface[],
            localRows: readonly SyncLocalRowInterface[],
            context: ChildSyncContextInterface
        ) {
            const { resolutions, unitIds, baseRows, isGated, isParentTimingUnchanged } = context;
            const tableDescriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const columns = tableDescriptor.columns.filter(
                ({ property }) => tableName !== entriesTable || property !== 'originalTransactionId'
            );
            const descriptor = { ...tableDescriptor, columns };
            const guardBaseValuation = yield* buildBaseValuationGuard(tableName, localRows, isParentTimingUnchanged);
            const authorship = SYNC_AUTHORSHIP_COLUMNS[tableName] ?? null;
            const serverIdentities = new Set(serverRows.map(row => `${row.syncZone}|${row.syncId}`));
            const localByIdentity = new Map(localRows.map(localRow => [identityOf(localRow), localRow]));
            const matchedLocalIds = new Set<number>();
            const keptColumns: string[] = [];
            const serverIds = new Set(serverRows.map(({ syncId }) => syncId));
            const removedRows = yield* Effect.forEach(
                [...baseRows.values()].filter(row => row.tableName === tableName && !serverIds.has(row.syncId)),
                row => Effect.map(toBaseCells(descriptor, row, unitIds), cells => ({ syncId: row.syncId, cells }))
            );
            const naturalKeys = tableName === entriesTable ? [] : (SYNC_CHILD_NATURAL_KEYS[tableName] ?? []);
            const isSameRow = (first: Readonly<Record<string, SyncCellType>>, second: Readonly<Record<string, SyncCellType>>) =>
                isSameEntryContent([first], [second], property => isEmptyArray(naturalKeys) || naturalKeys.includes(property));
            const findRecreatedLocal = (serverCells: Readonly<Record<string, SyncCellType>>, candidates: readonly SyncLocalRowInterface[]) => {
                if (tableName === entriesTable) {
                    return null;
                }

                const replacedIds = new Set(removedRows.filter(({ cells }) => isSameRow(cells, serverCells)).map(({ syncId }) => syncId));

                return candidates.find(row => replacedIds.has(String(row['sync_id']))) ?? null;
            };
            let isWritten = false;

            const oldPrimaryTags = localRows.filter(row => tableName === tagsTable && row['is_primary'] === 1);
            const clearOldPrimaryTags = Effect.forEach(
                oldPrimaryTags,
                row => repository.updateRow(tableName, row.localRowId, { is_primary: 0 }),
                { discard: true }
            );

            for (const serverRow of serverRows) {
                const serverCells = toServerCells(descriptor, serverRow, resolutions, unitIds);
                const exactLocal = localByIdentity.get(`${serverRow.syncZone}|${serverRow.syncId}`);
                const candidates = localRows.filter(
                    candidate => !matchedLocalIds.has(candidate.localRowId) && !serverIdentities.has(identityOf(candidate))
                );
                const adoptedLocal = isDefined(exactLocal)
                    ? null
                    : ((yield* findAdoptedLocal(serverRow, serverCells, candidates)) ?? findRecreatedLocal(serverCells, candidates));
                const localRow = exactLocal ?? adoptedLocal;
                const baseRow = baseRows.get(getSyncRowKey(tableName, serverRow.syncId));

                if (isDefined(localRow)) {
                    matchedLocalIds.add(localRow.localRowId);

                    if (isDefined(adoptedLocal)) {
                        yield* repository.updateRow(tableName, localRow.localRowId, {
                            sync_id: serverRow.syncId,
                            sync_zone: serverRow.syncZone
                        });
                    }

                    const localCells = toLocalCells(descriptor, localRow);
                    const baseCells = isDefined(baseRow)
                        ? yield* toBaseCells(descriptor, baseRow, unitIds)
                        : (removedRows.find(({ cells }) => isDefined(adoptedLocal) && isSameRow(cells, serverCells))?.cells ?? null);
                    const isConditionKept =
                        isGated &&
                        tableName === conditionsTable &&
                        isDefined(baseCells) &&
                        !isSameEntryContent([localCells], [baseCells]);
                    const result = mergeSyncRow({
                        local: localCells,
                        base: baseCells,
                        server: isConditionKept ? localCells : guardBaseValuation(localCells, serverCells),
                        localChanged: isGated ? null : new Set(),
                        authorship
                    });
                    const updates = diffSyncCells(descriptor, result.merged, localCells);

                    if (updates['is_primary'] === 1) {
                        yield* clearOldPrimaryTags;
                    }

                    if (isNotEmptyArray(Object.keys(updates))) {
                        yield* repository.updateRow(tableName, localRow.localRowId, updates);
                        isWritten = true;
                    }

                    if (isConditionKept || isNotEmptyArray(result.keptLocal)) {
                        keptColumns.push(tableName);
                    }
                } else if (isGated && (isDefined(baseRow) || removedRows.some(({ cells }) => isSameRow(cells, serverCells)))) {
                    keptColumns.push(tableName);
                } else {
                    if (serverCells['isPrimary'] === 1) {
                        yield* clearOldPrimaryTags;
                    }

                    yield* insertRow(serverRow, resolutions, unitIds);
                    isWritten = true;
                }
            }

            const unmatchedLocalRows = localRows.filter(
                candidate => !matchedLocalIds.has(candidate.localRowId) && !serverIdentities.has(identityOf(candidate))
            );

            if (SYNC_ADD_ONLY_CHILD_TABLES.has(tableName)) {
                if (isNotEmptyArray(unmatchedLocalRows)) {
                    keptColumns.push(tableName);
                }

                return { isWritten, keptColumns };
            }

            for (const localRow of unmatchedLocalRows) {
                const localCells = toLocalCells(descriptor, localRow);
                const isRemoved = removedRows.some(({ syncId, cells }) => syncId === localRow['sync_id'] || isSameRow(cells, localCells));

                if (!isGated || isRemoved) {
                    yield* repository.deleteRow(tableName, localRow.localRowId);
                    isWritten = true;
                } else {
                    keptColumns.push(tableName);
                }
            }

            return { isWritten, keptColumns };
        });

        const syncChildTable = Effect.fn('SyncChildApplyService.syncChildTable')(function* (
            unit: SyncApplyUnitInterface,
            tableName: string,
            parentLocalId: number,
            context: ChildSyncContextInterface
        ) {
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const findRows = repository.findChildren(
                tableName,
                getSyncColumnName(descriptor, descriptor.parentLink?.property ?? ''),
                parentLocalId
            );
            const localRows = yield* findRows;
            const serverRows = unit.decoded.rows.filter(row => row.tableName === tableName);

            const result = yield* syncRows(tableName, serverRows, localRows, context);

            if (tableName === tagsTable) {
                yield* keepPrimaryTag(yield* findRows, localRows, serverRows);
            }

            return result;
        });

        return { resolveReference, preResolveRows, toBaseCells, insertRow, syncRows, syncChildTable };
    })
}) {
    static readonly layer = Layer.effect(SyncChildApplyService, SyncChildApplyService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            CategoryRepository.layer,
            TagRepository.layer,
            TransactionEntryBaseValuationRepository.layer
        ])
    );
}
