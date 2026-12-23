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

                return [movedChild['account_id']].filter(isNumber);
            }

            const localId = yield* repository.insertRow(row.tableName, columns);

            unitIds.set(getSyncRowKey(row.tableName, row.syncId), localId);

            if (SYNC_SEARCH_TITLE_TABLES.has(row.tableName)) {
                yield* repository.refreshSearchTitle(row.tableName, localId);
            }

            return [];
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

        const findMovedRows = Effect.fnUntraced(function* (
            tableName: string,
            localRows: readonly SyncLocalRowInterface[],
            { baseRows, isGated }: ChildSyncContextInterface
        ) {
            if (!isGated) {
                return [];
            }

            const localIdentities = new Set(localRows.map(identityOf));
            const movedRows = yield* Effect.forEach(
                [...baseRows.values()].filter(row => row.tableName === tableName && !localIdentities.has(`${row.syncZone}|${row.syncId}`)),
                row => repository.findRow(tableName, row.syncZone, row.syncId)
            );

            return movedRows.filter(isDefined);
        });

        const isUnchangedSinceBase = Effect.fnUntraced(function* (
            localRow: SyncLocalRowInterface,
            tableName: string,
            { baseRows, unitIds }: ChildSyncContextInterface,
            movedRowIds: ReadonlySet<number>
        ) {
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const baseRow = baseRows.get(getSyncRowKey(tableName, String(localRow['sync_id'])));

            if (!isDefined(baseRow)) {
                return false;
            }

            const localCells = toLocalCells(descriptor, localRow);
            const baseCells = yield* toBaseCells(descriptor, baseRow, unitIds);
            const ignoredProperties = new Set(['syncId', ...(movedRowIds.has(localRow.localRowId) ? ['originalTransactionId'] : [])]);

            return Object.entries(baseCells).every(([property, cell]) => ignoredProperties.has(property) || localCells[property] === cell);
        });

        const syncChildTable = Effect.fn('SyncChildApplyService.syncChildTable')(function* (
            unit: SyncApplyUnitInterface,
            tableName: string,
            parentLocalId: number,
            context: ChildSyncContextInterface
        ) {
            const { resolutions, unitIds, baseRows, isGated, isParentTimingUnchanged } = context;
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const parentColumn = getSyncColumnName(descriptor, descriptor.parentLink?.property ?? '');
            const serverRows = unit.decoded.rows.filter(row => row.tableName === tableName);
            const localRows = yield* repository.findChildren(tableName, parentColumn, parentLocalId);
            const movedRows = yield* findMovedRows(tableName, localRows, context);
            const knownRows = [...localRows, ...movedRows];
            const guardBaseValuation = yield* buildBaseValuationGuard(tableName, knownRows, isParentTimingUnchanged);
            const authorship = SYNC_AUTHORSHIP_COLUMNS[tableName] ?? null;
            const naturalKeys = SYNC_CHILD_NATURAL_KEYS[tableName] ?? [];
            const serverIdentities = new Set(serverRows.map(row => `${row.syncZone}|${row.syncId}`));
            const localByIdentity = new Map(knownRows.map(localRow => [identityOf(localRow), localRow]));
            const matchedLocalIds = new Set<number>();
            const keptColumns: string[] = [];
            const accountIds: number[] = [];
            const holderIds: number[] = [];
            const movedRowIds = new Set(movedRows.map(({ localRowId }) => localRowId));
            const trackWrittenRow = (localRow: SyncLocalRowInterface, ...writtenAccountIds: readonly unknown[]) => {
                accountIds.push(...[localRow['account_id'], ...writtenAccountIds].filter(isNumber));
                holderIds.push(...(movedRowIds.has(localRow.localRowId) ? [localRow[parentColumn]].filter(isNumber) : []));
            };
            let isWritten = false;

            for (const serverRow of serverRows) {
                const serverCells = toServerCells(descriptor, serverRow, resolutions, unitIds);
                const exactLocal = localByIdentity.get(`${serverRow.syncZone}|${serverRow.syncId}`);
                const adoptedLocal =
                    isDefined(exactLocal) || isEmptyArray(naturalKeys)
                        ? null
                        : (localRows.find(
                              candidate =>
                                  !matchedLocalIds.has(candidate.localRowId) &&
                                  !serverIdentities.has(identityOf(candidate)) &&
                                  naturalKeys.every(property => toLocalCells(descriptor, candidate)[property] === serverCells[property])
                          ) ?? null);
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
                    const baseCells = isDefined(baseRow) ? yield* toBaseCells(descriptor, baseRow, unitIds) : null;
                    const result = mergeSyncRow({
                        local: localCells,
                        base: baseCells,
                        server: guardBaseValuation(localCells, serverCells),
                        localChanged: isGated ? null : new Set(),
                        authorship
                    });
                    const updates = diffSyncCells(descriptor, result.merged, localCells);

                    if (isNotEmptyArray(Object.keys(updates))) {
                        yield* repository.updateRow(tableName, localRow.localRowId, updates);
                        trackWrittenRow(localRow, result.merged['accountId']);
                        isWritten = true;
                    }

                    if (isNotEmptyArray(result.keptLocal) || movedRowIds.has(localRow.localRowId)) {
                        keptColumns.push(tableName);
                    }
                } else if (isGated && isDefined(baseRow)) {
                    keptColumns.push(tableName);
                } else {
                    accountIds.push(...(yield* insertRow(serverRow, resolutions, unitIds)));
                    isWritten = true;
                }
            }

            const isMergedOnServer = unit.decoded.rows[0].references.some(({ column }) => column === 'consolidationParentTransactionId');
            const unmatchedLocalRows = (isMergedOnServer ? localRows : knownRows).filter(
                candidate => !matchedLocalIds.has(candidate.localRowId) && !serverIdentities.has(identityOf(candidate))
            );

            if (SYNC_ADD_ONLY_CHILD_TABLES.has(tableName)) {
                if (isNotEmptyArray(unmatchedLocalRows)) {
                    keptColumns.push(tableName);
                }

                return { isWritten, keptColumns, accountIds, holderIds };
            }

            for (const localRow of unmatchedLocalRows) {
                const isRemovable = !isGated || (yield* isUnchangedSinceBase(localRow, tableName, context, movedRowIds));

                if (isRemovable) {
                    yield* repository.deleteRow(tableName, localRow.localRowId);
                    trackWrittenRow(localRow);
                    isWritten = true;
                } else {
                    keptColumns.push(tableName);
                }
            }

            return { isWritten, keptColumns, accountIds, holderIds };
        });

        return { resolveReference, preResolveRows, loadBaseRows, toBaseCells, insertRow, syncChildTable };
    })
}) {
    static readonly layer = Layer.effect(SyncChildApplyService, SyncChildApplyService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncRecordRepository.layer, TransactionEntryBaseValuationRepository.layer])
    );
}
