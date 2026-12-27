import { HOUSEHOLD_SYNC_ZONE } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../repository/sync-leaving-account.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { normalizeSyncCell } from '../utils/normalize-sync-cell.util';

import { SyncChildApplyService } from './sync-child-apply.service';
import { SyncEntryApplyService } from './sync-entry-apply.service';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncAbsenceInterface } from '../interface/sync-absence.interface';
import type { SyncApplyQueueInterface } from '../interface/sync-apply-queue.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncPreResolutionInterface } from '../interface/sync-pre-resolution.interface';
import type { Db, DbError } from '@budgie/contracts';

export class SyncReferenceService extends Context.Service<SyncReferenceService>()('@budgie/cloud-sync/SyncReferenceService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const leavingAccountRepository = yield* SyncLeavingAccountRepository;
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
            findAbsence: (missing: SyncRowReferenceInterface) => Effect.Effect<SyncAbsenceInterface | null, DbError, Db>,
            isFetching: boolean
        ) => Effect.Effect<
            SyncPreResolutionInterface & { readonly decoded: DecodedSyncRecordInterface; readonly omittedColumns: readonly string[] },
            DbError,
            Db
        > = Effect.fnUntraced(function* (decoded, omittedColumns, findAbsence, isFetching) {
            const { rows } = decoded;
            const unitKeys = new Set(rows.map(row => getSyncRowKey(row.tableName, row.syncId)));
            const { missing, resolutions } = yield* childApplyService.preResolveRows(rows, unitKeys);
            const absence = isDefined(missing) ? yield* findAbsence(missing) : null;

            if (!isDefined(missing) || !isDefined(absence)) {
                return { missing, resolutions, decoded, omittedColumns };
            }

            if (isFetching && absence.isAwaited) {
                return { missing: { ...missing, isAwaited: true }, resolutions, decoded, omittedColumns };
            }

            const names = rows
                .filter(row => absence.isRowKept && isNaming(row, missing))
                .map(row => (row === rows[0] ? getSyncColumnName(SYNC_TABLE_DESCRIPTORS[row.tableName], missing.column) : row.tableName));

            return yield* omitDeleted(
                { ...decoded, rows: omit(rows, missing, absence.isRowKept) },
                [...omittedColumns, ...names],
                findAbsence,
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
                const findAbsence = Effect.fnUntraced(function* (missing: SyncRowReferenceInterface) {
                    if (missing.kind !== SyncReferenceKindEnum.SYNC_ID || isArriving(missing.key)) {
                        return null;
                    }

                    if (
                        missing.tableName === 'accounts' &&
                        (yield* leavingAccountRepository.hasLeftTransfer(missing.key, decoded.recordName, isDeletion))
                    ) {
                        return { isRowKept: true, isAwaited: true };
                    }

                    if (
                        missing.column === 'consolidationParentTransactionId' ||
                        (!isDeletion && ledgerAccountProperties.has(missing.column)) ||
                        (!isNullable(parentRow.tableName, missing.column) && isNaming(parentRow, missing))
                    ) {
                        return null;
                    }

                    if (yield* mergeRepository.isDeletedHere(missing.key, decoded)) {
                        return { isRowKept: true, isAwaited: yield* mergeRepository.isDeletedInCloud(missing.key, decoded.zone) };
                    }

                    return decoded.zone === HOUSEHOLD_SYNC_ZONE && isDeleted(decoded.rows) ? { isRowKept: false, isAwaited: true } : null;
                });
                const resolved = yield* omitDeleted(decoded, [], findAbsence, isFetching);

                return { ...resolved, isDeletion };
            }),
            keepComment: Effect.fn('SyncReferenceService.keepComment')(function* (unit: SyncApplyUnitInterface) {
                const [{ tableName, syncZone, syncId, values }] = unit.decoded.rows;
                const local = yield* repository.findRow(tableName, syncZone, syncId);
                const { baseRows } = yield* entryApplyService.loadBase(unit, false);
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
        Layer.provide([
            SyncApplyRepository.layer,
            SyncLeavingAccountRepository.layer,
            SyncMergeRepository.layer,
            SyncChildApplyService.layer,
            SyncEntryApplyService.layer
        ])
    );
}
