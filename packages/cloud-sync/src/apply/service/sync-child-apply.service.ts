import { TransactionEntryBaseValuationRepository } from '@budgie/contracts';
import { getTableColumns } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNumber } from '@rnw-community/shared';

import { SYNC_ADD_ONLY_CHILD_TABLES } from '../constant/sync-add-only-child-tables.constant';
import { SYNC_AUTHORSHIP_COLUMNS } from '../constant/sync-authorship-columns.constant';
import { SYNC_CHILD_NATURAL_KEYS } from '../constant/sync-child-natural-keys.constant';
import { SYNC_INSERT_PLACEHOLDERS } from '../constant/sync-insert-placeholders.constant';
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

import { SyncReferenceResolutionService } from './sync-reference-resolution.service';

import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncTableDescriptorInterface } from '../../mapping/interface/sync-table-descriptor.interface';
import type { ChildSyncContextInterface } from '../interface/child-sync-context.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

export class SyncChildApplyService extends Context.Service<SyncChildApplyService>()('@budgie/cloud-sync/SyncChildApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const { resolveReference } = yield* SyncReferenceResolutionService;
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

            return (
                candidates.find(candidate =>
                    naturalKeys.every(property => toLocalCells(descriptor, candidate)[property] === serverCells[property])
                ) ?? null
            );
        });

        const withoutPlacement = (cells: Readonly<Record<string, SyncCellType>>): Record<string, SyncCellType> =>
            Object.fromEntries(Object.entries(cells).filter(([property]) => property !== 'originalTransactionId'));

        const syncRows = Effect.fn('SyncChildApplyService.syncRows')(function* (
            tableName: string,
            serverRows: readonly SyncRowInterface[],
            localRows: readonly SyncLocalRowInterface[],
            context: ChildSyncContextInterface & { readonly isAbsenceDeletion: boolean }
        ) {
            const { resolutions, unitIds, baseRows, isGated, isParentTimingUnchanged } = context;
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const readCells = tableName === entriesTable ? withoutPlacement : (cells: Record<string, SyncCellType>) => cells;
            const guardBaseValuation = yield* buildBaseValuationGuard(tableName, localRows, isParentTimingUnchanged);
            const authorship = SYNC_AUTHORSHIP_COLUMNS[tableName] ?? null;
            const serverIdentities = new Set(serverRows.map(row => `${row.syncZone}|${row.syncId}`));
            const localByIdentity = new Map(localRows.map(localRow => [identityOf(localRow), localRow]));
            const matchedLocalIds = new Set<number>();
            const keptColumns: string[] = [];
            let isWritten = false;

            for (const serverRow of serverRows) {
                const serverCells = readCells(toServerCells(descriptor, serverRow, resolutions, unitIds));
                const exactLocal = localByIdentity.get(`${serverRow.syncZone}|${serverRow.syncId}`);
                const adoptedLocal = isDefined(exactLocal)
                    ? null
                    : yield* findAdoptedLocal(
                          serverRow,
                          serverCells,
                          localRows.filter(
                              candidate => !matchedLocalIds.has(candidate.localRowId) && !serverIdentities.has(identityOf(candidate))
                          )
                      );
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

                    const localCells = readCells(toLocalCells(descriptor, localRow));
                    const storedCells = isDefined(baseRow) ? yield* toBaseCells(descriptor, baseRow, unitIds) : null;
                    const baseCells = isDefined(storedCells) ? readCells(storedCells) : null;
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
                        isWritten = true;
                    }

                    if (isNotEmptyArray(result.keptLocal)) {
                        keptColumns.push(tableName);
                    }
                } else if (isGated && isDefined(baseRow)) {
                    keptColumns.push(tableName);
                } else {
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

            for (const localRow of context.isAbsenceDeletion ? unmatchedLocalRows : []) {
                const baseRow = baseRows.get(getSyncRowKey(tableName, String(localRow['sync_id'])));
                const localCells = readCells(toLocalCells(descriptor, localRow));
                const storedCells = isDefined(baseRow) ? yield* toBaseCells(descriptor, baseRow, unitIds) : null;
                const baseCells = isDefined(storedCells) ? readCells(storedCells) : null;
                const isUnchanged =
                    isDefined(baseCells) && Object.entries(baseCells).every(([property, cell]) => localCells[property] === cell);

                if (!isGated || isUnchanged) {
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
            const localRows = yield* repository.findChildren(
                tableName,
                getSyncColumnName(descriptor, descriptor.parentLink?.property ?? ''),
                parentLocalId
            );
            const serverRows = unit.decoded.rows.filter(row => row.tableName === tableName);

            return yield* syncRows(tableName, serverRows, localRows, { ...context, isAbsenceDeletion: true });
        });

        return { toBaseCells, insertRow, syncRows, syncChildTable };
    })
}) {
    static readonly layer = Layer.effect(SyncChildApplyService, SyncChildApplyService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncReferenceResolutionService.layer, TransactionEntryBaseValuationRepository.layer])
    );
}
