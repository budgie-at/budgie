import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNumber } from '@rnw-community/shared';

import { SYNC_TABLE_DESCRIPTORS, SYNC_TRANSACTION_CHILD_TABLES } from '../constant/sync-table-descriptors.constant';
import { SyncPlainEditRepository } from '../repository/sync-plain-edit.repository';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { isSameStoredRows } from '../utils/is-same-stored-rows.util';
import { toLocalCells } from '../utils/to-local-cells.util';
import { toServerCells } from '../utils/to-server-cells.util';

import { SyncChildApplyService } from './sync-child-apply.service';

import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncPlainEditRowInterface } from '../interface/sync-plain-edit-row.interface';
import type { SyncPlainEditInterface } from '../interface/sync-plain-edit.interface';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';
import type { SyncStoredRowType } from '../type/sync-stored-row.type';

export class SyncPlainEditService extends Context.Service<SyncPlainEditService>()('@budgie/cloud-sync/SyncPlainEditService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncPlainEditRepository;
        const childApplyService = yield* SyncChildApplyService;
        const transactionsTable = 'transactions';
        const entriesTable = 'transaction_entries';
        const rowsPerUpdate = 200;
        const editableProperties = new Map<string, readonly string[]>([
            [transactionsTable, ['title', 'comment', 'updatedAt', 'updatedBy']],
            [entriesTable, ['categoryId', 'categorySource', 'updatedAt']]
        ]);

        const identityOf = (tableName: string, syncZone: unknown, syncId: unknown): string =>
            getSyncRowKey(tableName, `${String(syncZone)}|${String(syncId)}`);

        const keysOf = (units: readonly SyncApplyUnitInterface[]) =>
            units.map(({ decoded }) => ({ syncZone: decoded.zone, syncId: decoded.recordName }));

        const loadRows = Effect.fnUntraced(function* (keys: ReturnType<typeof keysOf>, isReadback: boolean) {
            const transactions = yield* repository.findSettled(keys, isReadback);
            const ids = transactions.map(({ localRowId }) => localRowId);
            const children = isEmptyArray(ids)
                ? []
                : yield* Effect.forEach(SYNC_TRANSACTION_CHILD_TABLES, tableName =>
                      repository
                          .findRows(tableName, 'transaction_id', ids)
                          .pipe(Effect.map(rows => rows.map((row): SyncStoredRowType => [tableName, row])))
                  );

            return [...transactions.map((row): SyncStoredRowType => [transactionsTable, row]), ...children.flat()];
        });

        const groupByTransaction = (rows: readonly SyncStoredRowType[]) => {
            const rowsById = Arr.groupBy(rows, ([tableName, row]) =>
                String(tableName === transactionsTable ? row.localRowId : row['transaction_id'])
            );

            return new Map(
                Object.values(rowsById).map(group => [
                    identityOf(transactionsTable, group[0][1]['sync_zone'], group[0][1]['sync_id']),
                    new Map(group.map(([tableName, row]) => [identityOf(tableName, row['sync_zone'], row['sync_id']), row]))
                ])
            );
        };

        const toEditRow = (
            row: SyncRowInterface,
            local: SyncLocalRowInterface,
            resolutions: SyncResolutionsType
        ): SyncPlainEditRowInterface | null => {
            const descriptor = SYNC_TABLE_DESCRIPTORS[row.tableName];
            const editable = editableProperties.get(row.tableName) ?? [];
            const localCells = toLocalCells(descriptor, local);
            const merged = { ...localCells, ...toServerCells(descriptor, row, resolutions, new Map()) };
            const changed = Object.keys(merged).filter(property => merged[property] !== localCells[property]);
            const columns = Object.fromEntries(editable.map(property => [getSyncColumnName(descriptor, property), merged[property]]));

            return changed.every(property => editable.includes(property))
                ? { tableName: row.tableName, expected: { ...local, ...columns }, isChanged: !isEmptyArray(changed), columns }
                : null;
        };

        const toEdit = (
            { decoded }: SyncApplyUnitInterface,
            localRows: ReadonlyMap<string, SyncLocalRowInterface>,
            resolutions: SyncResolutionsType
        ): SyncPlainEditInterface | null => {
            const rows = decoded.rows.flatMap(row => {
                const local = localRows.get(identityOf(row.tableName, row.syncZone, row.syncId));

                return isDefined(local) && resolutions.has(row) ? (toEditRow(row, local, resolutions) ?? []) : [];
            });

            if (rows.length !== decoded.rows.length) {
                return null;
            }

            const changedTables = new Set(rows.filter(({ isChanged }) => isChanged).map(({ tableName }) => tableName));
            const accountIds = [...localRows.values()].map(local => local['account_id']).filter(isNumber);

            return {
                rows,
                outcome: {
                    missing: null,
                    isLocalKept: false,
                    isWritten: changedTables.size > 0,
                    touchedRows: decoded.rows
                        .filter(({ tableName }) => tableName === transactionsTable || changedTables.has(tableName))
                        .map(row => [row.tableName, row.syncId] as const),
                    accountIds: [...new Set(accountIds)].sort((left, right) => left - right),
                    keptColumns: null,
                    leftMergeIds: [],
                    localId: rows[0].expected.localRowId
                }
            };
        };

        const findEdits = Effect.fn('SyncPlainEditService.findEdits')(function* (units: readonly SyncApplyUnitInterface[]) {
            const localRows = groupByTransaction(isEmptyArray(units) ? [] : yield* loadRows(keysOf(units), false));
            const candidates = units.flatMap(unit => {
                const local = localRows.get(identityOf(transactionsTable, unit.decoded.zone, unit.decoded.recordName));

                return isDefined(local) && local.size === unit.decoded.rows.length ? [[unit, local] as const] : [];
            });

            if (isEmptyArray(candidates)) {
                return new Map<SyncApplyUnitInterface, SyncPlainEditInterface>();
            }

            const resolutions = yield* childApplyService.resolveKnown(
                candidates.flatMap(([{ decoded }]) => decoded.rows),
                new Set(candidates.map(([{ decoded }]) => getSyncRowKey(transactionsTable, decoded.recordName)))
            );

            return new Map(
                candidates.flatMap(([unit, local]) => {
                    const edit = toEdit(unit, local, resolutions);

                    return isDefined(edit) ? [[unit, edit] as const] : [];
                })
            );
        });

        return {
            findEdits,
            edit: Effect.fn('SyncPlainEditService.edit')(function* (
                units: readonly SyncApplyUnitInterface[],
                edits: ReadonlyMap<SyncApplyUnitInterface, SyncPlainEditInterface>
            ) {
                const unitEdits = yield* Effect.forEach(units, unit => Effect.fromNullishOr(edits.get(unit)));
                const rows = unitEdits.flatMap(unitEdit => unitEdit.rows);
                const changed = rows.filter(({ isChanged }) => isChanged);
                const expected = rows.map((row): SyncStoredRowType => [row.tableName, row.expected]);

                for (const tableName of editableProperties.keys()) {
                    for (const chunk of Arr.chunksOf(
                        changed.filter(row => row.tableName === tableName),
                        rowsPerUpdate
                    )) {
                        yield* repository.updateRows(tableName, chunk);
                    }
                }

                const keys = keysOf(units);

                yield* repository.findBlocked(keys).pipe(Effect.filterOrFail(isEmptyArray));

                return {
                    outcomes: unitEdits.map(({ outcome }) => outcome),
                    verify: loadRows(keys, true).pipe(Effect.filterOrFail(stored => isSameStoredRows(expected, stored)))
                };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncPlainEditService, SyncPlainEditService.make).pipe(
        Layer.provide([SyncPlainEditRepository.layer, SyncChildApplyService.layer])
    );
}
