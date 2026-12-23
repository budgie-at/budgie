import { SyncRecordRepository, TransactionEntryBaseValuationRepository } from '@budgie/contracts';
import { getTableColumns } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNumber, isString } from '@rnw-community/shared';

import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { decodeSyncRecord } from '../../mapping/utils/decode-sync-record.util';
import { joinSplitTransactions } from '../../mapping/utils/join-split-transactions.util';
import { SYNC_ADD_ONLY_CHILD_TABLES } from '../constant/sync-add-only-child-tables.constant';
import { SYNC_AUTHORSHIP_COLUMNS } from '../constant/sync-authorship-columns.constant';
import { SYNC_CHILD_NATURAL_KEYS } from '../constant/sync-child-natural-keys.constant';
import { SYNC_INSERT_PLACEHOLDERS } from '../constant/sync-insert-placeholders.constant';
import { SYNC_JSON_UNKNOWN_SCHEMA } from '../constant/sync-json-unknown-schema.constant';
import { SYNC_SEARCH_TITLE_TABLES, SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { diffSyncCells } from '../utils/diff-sync-cells.util';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { mergeSyncRow } from '../utils/merge-sync-row.util';
import { normalizeSyncCell } from '../utils/normalize-sync-cell.util';
import { readSyncReferenceId } from '../utils/read-sync-reference-id.util';
import { toLocalCells } from '../utils/to-local-cells.util';
import { toServerCells } from '../utils/to-server-cells.util';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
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

const TRANSACTIONS_TABLE = 'transactions';

export class SyncChildApplyService extends Context.Service<SyncChildApplyService>()('@budgie/cloud-sync/SyncChildApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const recordRepository = yield* SyncRecordRepository;
        const transactionEntryBaseValuationRepository = yield* TransactionEntryBaseValuationRepository;
        const entriesTable = 'transaction_entries';
        const originalTransactionProperty = 'originalTransactionId';
        const originalTransactionColumn = 'original_transaction_id';
        const baseValuationProperties = ['baseInstrumentId', 'baseExchangeRate', 'baseAmount'];
        const locallyDerivedProperties = new Set(['syncId', originalTransactionProperty, ...baseValuationProperties]);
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
            for (const record of yield* repository.findFamilyRecords(linkId)) {
                const localId =
                    record.syncId === linkId ? null : yield* repository.findLocalId(TRANSACTIONS_TABLE, record.syncZone, record.syncId);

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

            return localId ?? (reference.tableName === TRANSACTIONS_TABLE ? yield* findSplitHomeLocalId(reference.key) : null);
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

                if (isDefined(directId) || reference.tableName !== TRANSACTIONS_TABLE) {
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

                        if (!isDefined(localId)) {
                            return { missing: reference, resolutions } satisfies SyncPreResolutionInterface;
                        }

                        rowResolutions.set(reference.column, localId);
                    }
                }

                resolutions.set(row, rowResolutions);
            }

            return { missing: null, resolutions } satisfies SyncPreResolutionInterface;
        });

        const decodeStoredRecord = (payload: string) =>
            Schema.decodeEffect(SYNC_JSON_UNKNOWN_SCHEMA)(payload).pipe(Effect.andThen(decodeSyncRecord));

        const loadBaseRows = Effect.fn('SyncChildApplyService.loadBaseRows')(function* (unit: SyncApplyUnitInterface) {
            const storedRecords = yield* recordRepository.findByKeys(
                unit.sources.map(source => ({ syncZone: source.decoded.zone, syncId: source.decoded.recordName }))
            );
            const storedByKey = new Map(storedRecords.map(record => [`${record.syncZone}|${record.syncId}`, record]));
            const baseRecords: DecodedSyncRecordInterface[] = [];

            for (const source of unit.sources) {
                const stored = storedByKey.get(`${source.decoded.zone}|${source.decoded.recordName}`);

                if (isDefined(stored) && isString(stored.payload)) {
                    const baseRecord = yield* Effect.result(decodeStoredRecord(stored.payload));

                    if (Result.isSuccess(baseRecord)) {
                        baseRecords.push(baseRecord.success);
                    }
                }
            }

            const joinedBaseRecords = baseRecords.length === unit.sources.length ? joinSplitTransactions(baseRecords).joined : baseRecords;

            return new Map<string, SyncRowInterface>(
                joinedBaseRecords.flatMap(({ rows }) => rows).map(row => [getSyncRowKey(row.tableName, row.syncId), row])
            );
        });

        const isUnchangedSinceBase = Effect.fnUntraced(function* (
            localRow: SyncLocalRowInterface,
            tableName: string,
            { baseRows, unitIds }: ChildSyncContextInterface
        ) {
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const baseRow = baseRows.get(getSyncRowKey(tableName, String(localRow['sync_id'])));

            if (!isDefined(baseRow)) {
                return false;
            }

            const localCells = toLocalCells(descriptor, localRow);
            const baseCells = yield* toBaseCells(descriptor, baseRow, unitIds);

            return Object.entries(baseCells).every(
                ([property, cell]) => locallyDerivedProperties.has(property) || localCells[property] === cell
            );
        });

        const findAdoptableRow = (
            candidates: readonly SyncLocalRowInterface[],
            tableName: string,
            serverCells: Readonly<Record<string, SyncCellType>>
        ): SyncLocalRowInterface | null => {
            const naturalKeys = SYNC_CHILD_NATURAL_KEYS[tableName] ?? [];

            return isEmptyArray(naturalKeys)
                ? null
                : (candidates.find(candidate => {
                      const localCells = toLocalCells(SYNC_TABLE_DESCRIPTORS[tableName], candidate);

                      return naturalKeys.every(property => localCells[property] === serverCells[property]);
                  }) ?? null);
        };

        const buildHeldPlacement = (
            mergeId: unknown,
            localCells: Readonly<Record<string, SyncCellType>>,
            serverCells: Readonly<Record<string, SyncCellType>>
        ): Readonly<Record<string, SyncCellType>> => ({
            [originalTransactionProperty]: (isDefined(mergeId) ? localCells : serverCells)[originalTransactionProperty] ?? null
        });

        const findHeldRows = (tableName: string, parentLocalId: number) =>
            tableName === entriesTable
                ? repository.findChildren(entriesTable, originalTransactionColumn, parentLocalId)
                : Effect.succeed([]);

        const removeUnmatchedRows = Effect.fnUntraced(function* (
            unmatchedRows: readonly SyncLocalRowInterface[],
            tableName: string,
            context: ChildSyncContextInterface
        ) {
            const removedRows: SyncLocalRowInterface[] = [];

            if (SYNC_ADD_ONLY_CHILD_TABLES.has(tableName)) {
                return removedRows;
            }

            for (const localRow of unmatchedRows) {
                if (!context.isGated || (yield* isUnchangedSinceBase(localRow, tableName, context))) {
                    yield* repository.deleteRow(tableName, localRow.localRowId);
                    removedRows.push(localRow);
                }
            }

            return removedRows;
        });

        const syncChildTable = Effect.fn('SyncChildApplyService.syncChildTable')(function* (
            unit: SyncApplyUnitInterface,
            tableName: string,
            parentLocalId: number,
            context: ChildSyncContextInterface
        ) {
            const { resolutions, unitIds, baseRows, isGated, isParentTimingUnchanged, isMergedLocally, isUnmergedOnServer } = context;
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const parentColumn = getSyncColumnName(descriptor, descriptor.parentLink?.property ?? '');
            const serverRows = unit.decoded.rows.filter(row => row.tableName === tableName);
            const localRows = yield* repository.findChildren(tableName, parentColumn, parentLocalId);
            const heldRows = yield* findHeldRows(tableName, parentLocalId);
            const knownRows = [...localRows, ...heldRows];
            const mergeId = isMergedLocally && isUnmergedOnServer ? heldRows.at(0)?.[parentColumn] : null;
            const guardBaseValuation = yield* buildBaseValuationGuard(tableName, knownRows, isParentTimingUnchanged);
            const serverIdentities = new Set(serverRows.map(row => `${row.syncZone}|${row.syncId}`));
            const localByIdentity = new Map(knownRows.map(localRow => [identityOf(localRow), localRow]));
            const matchedLocalIds = new Set<number>();
            const isUnmatched = (candidate: SyncLocalRowInterface) =>
                !matchedLocalIds.has(candidate.localRowId) && !serverIdentities.has(identityOf(candidate));
            const keptColumns: string[] = [];
            const accountIds: number[] = [];
            const holderIds: number[] = [];
            const trackHeldRow = (localRow: SyncLocalRowInterface, ...cells: readonly Readonly<Record<string, SyncCellType>>[]) => {
                if (!heldRows.includes(localRow)) {
                    return;
                }

                holderIds.push(Number(localRow[parentColumn]));
                accountIds.push(...cells.map(({ accountId }) => accountId).filter(isNumber));
                keptColumns.push(...(isDefined(mergeId) ? [tableName] : []));
            };
            let isWritten = false;

            for (const serverRow of serverRows) {
                const serverCells = toServerCells(descriptor, serverRow, resolutions, unitIds);
                const exactLocal = localByIdentity.get(`${serverRow.syncZone}|${serverRow.syncId}`);
                const localRow = exactLocal ?? findAdoptableRow(knownRows.filter(isUnmatched), tableName, serverCells);

                if (isDefined(localRow)) {
                    matchedLocalIds.add(localRow.localRowId);

                    if (!isDefined(exactLocal)) {
                        yield* repository.updateRow(tableName, localRow.localRowId, {
                            sync_id: serverRow.syncId,
                            sync_zone: serverRow.syncZone
                        });
                        trackHeldRow(localRow);
                    }

                    const localCells = toLocalCells(descriptor, localRow);
                    const baseRow = baseRows.get(getSyncRowKey(tableName, serverRow.syncId));
                    const result = mergeSyncRow({
                        local: localCells,
                        base: isDefined(baseRow) ? yield* toBaseCells(descriptor, baseRow, unitIds) : null,
                        server: guardBaseValuation(localCells, serverCells),
                        localChanged: isGated ? null : new Set(),
                        authorship: SYNC_AUTHORSHIP_COLUMNS[tableName] ?? null
                    });
                    const isHeld = heldRows.includes(localRow);
                    const placement = isHeld ? buildHeldPlacement(mergeId, localCells, serverCells) : {};
                    const updates = {
                        ...diffSyncCells(descriptor, { ...result.merged, ...placement }, localCells),
                        ...(isHeld && !isDefined(mergeId) && { [parentColumn]: parentLocalId })
                    };

                    if (isNotEmptyArray(Object.keys(updates))) {
                        yield* repository.updateRow(tableName, localRow.localRowId, updates);
                        trackHeldRow(localRow, localCells, result.merged);
                        isWritten = true;
                    }

                    if (isNotEmptyArray(result.keptLocal)) {
                        keptColumns.push(tableName);
                    }
                } else if (isGated && baseRows.has(getSyncRowKey(tableName, serverRow.syncId))) {
                    keptColumns.push(tableName);
                } else {
                    const localId = yield* insertRow(serverRow, resolutions, unitIds);

                    if (isNumber(mergeId)) {
                        yield* repository.updateRow(tableName, localId, {
                            [parentColumn]: mergeId,
                            [originalTransactionColumn]: parentLocalId
                        });
                        trackHeldRow(heldRows[0], serverCells);
                    }

                    isWritten = true;
                }
            }

            const unmatchedRows = (isUnmergedOnServer ? knownRows : localRows).filter(isUnmatched);
            const removedRows = yield* removeUnmatchedRows(unmatchedRows, tableName, context);

            for (const removedRow of removedRows) {
                trackHeldRow(removedRow, toLocalCells(descriptor, removedRow));
            }

            if (removedRows.length < unmatchedRows.length) {
                keptColumns.push(tableName);
            }

            return { isWritten: isWritten || isNotEmptyArray(removedRows), keptColumns, accountIds, holderIds };
        });

        return { resolveReference, preResolveRows, loadBaseRows, toBaseCells, insertRow, syncChildTable };
    })
}) {
    static readonly layer = Layer.effect(SyncChildApplyService, SyncChildApplyService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncRecordRepository.layer, TransactionEntryBaseValuationRepository.layer])
    );
}
