import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { normalizeSyncCell } from '../utils/normalize-sync-cell.util';

import { SyncChildApplyService } from './sync-child-apply.service';
import { SyncEntryApplyService } from './sync-entry-apply.service';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncApplyQueueInterface } from '../interface/sync-apply-queue.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncPreResolutionInterface } from '../interface/sync-pre-resolution.interface';
import type { Db, DbError } from '@budgie/contracts';

export class SyncReferenceService extends Context.Service<SyncReferenceService>()('@budgie/cloud-sync/SyncReferenceService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const entryApplyService = yield* SyncEntryApplyService;
        const childApplyService = yield* SyncChildApplyService;
        const ledgerAccountProperties = new Set(['fromAccountId', 'toAccountId', 'accountId']);

        const isNullable = (tableName: string, property: string): boolean =>
            SYNC_TABLE_DESCRIPTORS[tableName].columns.some(column => column.property === property && column.isNullable);

        const isNaming = ({ references }: SyncRowInterface, { column, key }: SyncRowReferenceInterface): boolean =>
            references.some(reference => reference.column === column && reference.key === key);

        const isDeleted = ([parentRow, ...children]: readonly SyncRowInterface[]): boolean =>
            isDefined(parentRow.values['deletedAt']) && !children.some(row => row.tableName === 'transaction_entries');

        const isNamedInUse = (rows: readonly SyncRowInterface[], missing: SyncRowReferenceInterface): boolean =>
            !isDeleted(rows) &&
            rows.some(
                row =>
                    isNaming(row, missing) &&
                    (row === rows[0] || (!isDefined(row.values['deletedAt']) && row.tableName !== 'budget_limit_changes'))
            );

        const omit = (rows: readonly SyncRowInterface[], missing: SyncRowReferenceInterface, isRowKept: boolean): SyncRowInterface[] =>
            rows
                .filter(row => !isNaming(row, missing) || row === rows[0] || (isRowKept && isNullable(row.tableName, missing.column)))
                .map(row => ({
                    ...row,
                    references: row.references.filter(({ column, key }) => column !== missing.column || key !== missing.key)
                }));

        const omitDeleted: (
            decoded: DecodedSyncRecordInterface,
            omittedColumns: readonly string[],
            isOptional: (missing: SyncRowReferenceInterface) => boolean,
            isFetching: boolean
        ) => Effect.Effect<
            SyncPreResolutionInterface & { readonly decoded: DecodedSyncRecordInterface; readonly omittedColumns: readonly string[] },
            DbError,
            Db
        > = Effect.fnUntraced(function* (decoded, omittedColumns, isOptional, isFetching) {
            const { rows } = decoded;
            const unitKeys = new Set(rows.map(row => getSyncRowKey(row.tableName, row.syncId)));
            const { missing, resolutions } = yield* childApplyService.preResolveRows(rows, unitKeys);

            const isDeletedHere = isDefined(missing) && isOptional(missing) && (yield* mergeRepository.isDeletedHere(missing.key, decoded));

            if (!isDefined(missing) || !isOptional(missing) || (!isDeletedHere && isNamedInUse(rows, missing))) {
                return { missing, resolutions, decoded, omittedColumns };
            }

            if (isFetching && (!isDeletedHere || (yield* mergeRepository.isDeletedInCloud(missing.key, decoded.zone)))) {
                return { missing: { ...missing, isAwaited: true }, resolutions, decoded, omittedColumns };
            }

            const names = rows
                .filter(row => isDeletedHere && isNaming(row, missing))
                .map(row => (row === rows[0] ? getSyncColumnName(SYNC_TABLE_DESCRIPTORS[row.tableName], missing.column) : row.tableName));

            return yield* omitDeleted(
                { ...decoded, rows: omit(rows, missing, isDeletedHere) },
                [...omittedColumns, ...names],
                isOptional,
                isFetching
            );
        });

        return {
            resolve: Effect.fn('SyncReferenceService.resolve')(function* (
                decoded: DecodedSyncRecordInterface,
                { isArriving, isFetching }: SyncApplyQueueInterface
            ) {
                const [parentRow] = decoded.rows;
                const isDeletion = parentRow.tableName === 'transactions' && isDeleted(decoded.rows);
                const resolved = yield* omitDeleted(
                    decoded,
                    [],
                    missing =>
                        missing.kind === SyncReferenceKindEnum.SYNC_ID &&
                        !isArriving(missing.key) &&
                        missing.column !== 'consolidationParentTransactionId' &&
                        (isDeletion || !ledgerAccountProperties.has(missing.column)) &&
                        (isNullable(parentRow.tableName, missing.column) || !isNaming(parentRow, missing)),
                    isFetching
                );

                return { ...resolved, isDeletion };
            }),
            keepComment: Effect.fn('SyncReferenceService.keepComment')(function* (unit: SyncApplyUnitInterface) {
                const [{ tableName, syncZone, syncId, values }] = unit.decoded.rows;
                const local = yield* repository.findRow(tableName, syncZone, syncId);
                const { baseRows } = yield* entryApplyService.loadBase(unit);
                const [comment, baseComment] = [values, baseRows.get(getSyncRowKey(tableName, syncId))?.values].map(cells =>
                    normalizeSyncCell(cells?.['comment'])
                );

                if (isDefined(local) && isDefined(comment) && comment !== baseComment && (local['comment'] ?? null) === baseComment) {
                    yield* repository.updateRow(tableName, local.localRowId, { comment });
                }
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncReferenceService, SyncReferenceService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncMergeRepository.layer, SyncChildApplyService.layer, SyncEntryApplyService.layer])
    );
}
