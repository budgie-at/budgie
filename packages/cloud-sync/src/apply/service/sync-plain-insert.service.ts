import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { SyncPlainEditRepository } from '../repository/sync-plain-edit.repository';
import { SyncPlainInsertRepository } from '../repository/sync-plain-insert.repository';
import { buildSyncInsertColumns } from '../utils/build-sync-insert-columns.util';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { groupAdjacent } from '../utils/group-adjacent.util';
import { isSameStoredRows } from '../utils/is-same-stored-rows.util';

import { SyncChildApplyService } from './sync-child-apply.service';

import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncUnitOutcomeInterface } from '../interface/sync-unit-outcome.interface';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';
import type { SyncStoredRowType } from '../type/sync-stored-row.type';

export class SyncPlainInsertService extends Context.Service<SyncPlainInsertService>()('@budgie/cloud-sync/SyncPlainInsertService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncPlainInsertRepository;
        const editRepository = yield* SyncPlainEditRepository;
        const childApplyService = yield* SyncChildApplyService;
        const mergeRepository = yield* SyncMergeRepository;
        const transactionsTable = 'transactions';
        const entriesTable = 'transaction_entries';
        const plainTables = new Set([transactionsTable, entriesTable, 'transaction_tags']);
        const zones = new Set<string>([PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]);
        const rowsPerInsert = 50;
        const absentReferences = new Map(
            Arr.fromIterable(plainTables).map(tableName => {
                const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];

                return [
                    tableName,
                    Object.fromEntries(
                        descriptor.columns
                            .filter(({ reference, isNullable }) => isDefined(reference) && isNullable)
                            .map(({ property }) => [getSyncColumnName(descriptor, property), null])
                    )
                ] as const;
            })
        );

        const rowKeysOf = ({ decoded }: SyncApplyUnitInterface) => decoded.rows.map(row => getSyncRowKey(row.tableName, row.syncId));

        const isPlainReference = ({ column, tableName, key }: SyncRowReferenceInterface, recordName: string): boolean =>
            column !== 'yieldSourceAccountId' && (tableName !== transactionsTable || (column === 'transactionId' && key === recordName));

        const isPlain = (unit: SyncApplyUnitInterface, rowKeys: readonly string[]): boolean => {
            const { decoded, sources, movedTo, movedFrom } = unit;
            const [{ values }] = decoded.rows;

            return (
                decoded === sources[0].decoded &&
                zones.has(decoded.zone) &&
                ![movedTo, movedFrom, values['deletedAt'], values['consolidationType'], values['yieldKind']].some(isDefined) &&
                new Set(rowKeys).size === rowKeys.length &&
                decoded.rows.every(
                    ({ tableName, references }) =>
                        plainTables.has(tableName) && references.every(reference => isPlainReference(reference, decoded.recordName))
                )
            );
        };

        const insertRows = Effect.fnUntraced(function* (
            tableName: string,
            rows: readonly SyncRowInterface[],
            resolutions: SyncResolutionsType,
            unitIds: Map<string, number>
        ) {
            const expected: SyncStoredRowType[] = [];
            const cells = rows.map(row => ({
                ...absentReferences.get(tableName),
                ...buildSyncInsertColumns(SYNC_TABLE_DESCRIPTORS[tableName], row, resolutions, unitIds)
            }));

            for (const chunk of groupAdjacent(cells, row => Object.keys(row).join(','), rowsPerInsert)) {
                const inserted = yield* repository.insertRows(tableName, chunk);
                const insertedById = new Map(inserted.map(row => [row['sync_id'], row]));

                for (const planned of chunk) {
                    const row = insertedById.get(planned['sync_id']);

                    if (isDefined(row)) {
                        expected.push([tableName, { ...row, ...planned }]);
                        unitIds.set(getSyncRowKey(tableName, String(planned['sync_id'])), row.localRowId);
                    }
                }
            }

            return expected;
        });

        const loadRows = (transactionIds: readonly number[]) =>
            Effect.forEach(plainTables, tableName =>
                editRepository
                    .findRows(tableName, tableName === transactionsTable ? 'id' : 'transaction_id', transactionIds)
                    .pipe(Effect.map(rows => rows.map((row): SyncStoredRowType => [tableName, row])))
            ).pipe(Effect.map(Arr.flatten));

        return {
            split: (units: readonly SyncApplyUnitInterface[]) => {
                const segments: { readonly isPlain: boolean; readonly units: SyncApplyUnitInterface[] }[] = [];
                const seen = new Set<string>();

                for (const unit of units) {
                    const keys = rowKeysOf(unit);
                    const isUnitPlain = isPlain(unit, keys);
                    const current = segments.at(-1);

                    if (isDefined(current) && current.isPlain === isUnitPlain && !(isUnitPlain && keys.some(key => seen.has(key)))) {
                        current.units.push(unit);
                    } else {
                        seen.clear();
                        segments.push({ isPlain: isUnitPlain, units: [unit] });
                    }

                    keys.forEach(key => seen.add(key));
                }

                return segments;
            },
            findInsertable: Effect.fn('SyncPlainInsertService.findInsertable')(function* (units: readonly SyncApplyUnitInterface[]) {
                const rows = units.flatMap(({ decoded }) => decoded.rows);
                const takenIds = yield* repository.findTaken(rows.map(({ syncId }) => syncId));
                const taken = new Set(takenIds);
                const free = units.filter(({ decoded }) => !decoded.rows.some(({ syncId }) => taken.has(syncId)));

                const resolutions = yield* childApplyService.resolveKnown(
                    free.flatMap(({ decoded }) => decoded.rows),
                    new Set(free.map(({ decoded }) => getSyncRowKey(transactionsTable, decoded.recordName)))
                );

                return {
                    insertable: new Set(free.filter(({ decoded }) => decoded.rows.every(row => resolutions.has(row)))),
                    resolutions
                };
            }),
            insert: Effect.fn('SyncPlainInsertService.insert')(function* (
                units: readonly SyncApplyUnitInterface[],
                resolutions: SyncResolutionsType
            ) {
                const rows = units.flatMap(({ decoded }) => decoded.rows);
                const unitIds = new Map<string, number>();
                const inserted = yield* Effect.forEach(plainTables, tableName =>
                    insertRows(
                        tableName,
                        rows.filter(row => row.tableName === tableName),
                        resolutions,
                        unitIds
                    )
                );
                const expected = inserted.flat();

                yield* loadRows(inserted[0].map(([, { localRowId }]) => localRowId)).pipe(
                    Effect.filterOrFail(stored => expected.length === rows.length && isSameStoredRows(expected, stored))
                );

                return units.map(({ decoded }): SyncUnitOutcomeInterface => ({
                    missing: null,
                    isLocalKept: false,
                    isWritten: true,
                    touchedRows: decoded.rows.map(row => [row.tableName, row.syncId] as const),
                    accountIds: decoded.rows
                        .filter(({ tableName }) => tableName === entriesTable)
                        .map(row => resolutions.get(row)?.get('accountId'))
                        .filter(isDefined)
                        .sort((left, right) => left - right),
                    keptColumns: null,
                    leftMergeIds: [],
                    localId: unitIds.get(getSyncRowKey(transactionsTable, decoded.recordName)) ?? null
                }));
            }),
            confirm: (outcomes: readonly SyncUnitOutcomeInterface[]) =>
                mergeRepository
                    .findStaleHomes(outcomes.map(({ localId }) => localId).filter(isDefined))
                    .pipe(Effect.filterOrFail(isEmptyArray))
        };
    })
}) {
    static readonly layer = Layer.effect(SyncPlainInsertService, SyncPlainInsertService.make).pipe(
        Layer.provide([
            SyncPlainInsertRepository.layer,
            SyncPlainEditRepository.layer,
            SyncChildApplyService.layer,
            SyncMergeRepository.layer
        ])
    );
}
