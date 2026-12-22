import { CategorySourceEnum, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncRecordRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isString } from '@rnw-community/shared';

import { decodeSyncRecord } from '../../mapping/utils/decode-sync-record.util';
import { deriveTransactionLinkId } from '../../mapping/utils/derive-transaction-link-id.util';
import { joinSplitTransactions } from '../../mapping/utils/join-split-transactions.util';
import { SYNC_JSON_UNKNOWN_SCHEMA } from '../constant/sync-json-unknown-schema.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncEntrySetDecisionEnum } from '../enum/sync-entry-set-decision.enum';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { decideEntrySet } from '../utils/decide-entry-set.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { toLocalCells } from '../utils/to-local-cells.util';

import { SyncChildApplyService } from './sync-child-apply.service';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { ChildSyncContextInterface } from '../interface/child-sync-context.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';

export class SyncEntryApplyService extends Context.Service<SyncEntryApplyService>()('@budgie/cloud-sync/SyncEntryApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const recordRepository = yield* SyncRecordRepository;
        const childApplyService = yield* SyncChildApplyService;
        const entriesTable = 'transaction_entries';
        const originalProperty = 'originalTransactionId';
        const userCategorySource: string = CategorySourceEnum.USER;
        const ignoredProperties = new Set(['syncId', originalProperty, 'baseInstrumentId', 'baseExchangeRate', 'baseAmount']);
        const isCategoryReference = ({ column }: SyncRowReferenceInterface): boolean => column === 'categoryId';

        const decodeStoredRecords = Effect.fnUntraced(function* (keys: Parameters<typeof recordRepository.findByKeys>[0]) {
            const records: DecodedSyncRecordInterface[] = [];

            for (const { payload } of yield* recordRepository.findByKeys(keys)) {
                if (isString(payload) && !isNotEmptyString(readStoredMovedTo(payload))) {
                    const record = yield* Effect.result(
                        Schema.decodeEffect(SYNC_JSON_UNKNOWN_SCHEMA)(payload).pipe(Effect.andThen(decodeSyncRecord))
                    );

                    if (Result.isSuccess(record)) {
                        records.push(record.success);
                    }
                }
            }

            const { joined, unmatched } = joinSplitTransactions(records);

            return [...joined, ...unmatched].flatMap(({ rows }) => rows);
        });

        const loadStoredTransaction = (name: string) =>
            decodeStoredRecords(
                [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].flatMap(syncZone =>
                    [name, deriveTransactionLinkId(name)].map(syncId => ({ syncZone, syncId }))
                )
            );

        const findCopies = (rows: readonly SyncRowInterface[], sourceName: string): SyncRowInterface[] => {
            const sourceNames = new Set([sourceName, deriveTransactionLinkId(sourceName)]);

            return rows
                .filter(
                    row =>
                        row.tableName === entriesTable &&
                        row.references.some(({ column, key }) => column === originalProperty && sourceNames.has(key))
                )
                .map(row => ({
                    ...row,
                    references: row.references
                        .filter(({ column }) => column !== originalProperty)
                        .map(reference => (reference.column === 'transactionId' ? { ...reference, key: sourceName } : reference))
                }));
        };

        const findOwnEntries = (rows: readonly SyncRowInterface[]): SyncRowInterface[] =>
            rows.filter(row => row.tableName === entriesTable && !row.references.some(({ column }) => column === originalProperty));

        const findMergeName = (rows: readonly SyncRowInterface[]): string | null =>
            rows
                .filter(row => row.tableName === 'transactions')
                .flatMap(row => row.references)
                .find(({ column }) => column === 'consolidationParentTransactionId')?.key ?? null;

        const findBaseEntries = Effect.fnUntraced(function* (rows: readonly SyncRowInterface[], name: string) {
            const own = findOwnEntries(rows);
            const mergeName = findMergeName(rows);

            if (isNotEmptyArray(own) || !isDefined(mergeName)) {
                return isNotEmptyArray(rows) ? own : null;
            }

            const mergeRows = yield* loadStoredTransaction(mergeName);
            const copies = findCopies(mergeRows, name);

            return isNotEmptyArray(copies) ? copies : null;
        });

        const isSameContent = Effect.fnUntraced(function* (localRows: readonly SyncLocalRowInterface[], rows: readonly SyncRowInterface[]) {
            const descriptor = SYNC_TABLE_DESCRIPTORS[entriesTable];
            const rowsById = new Map(rows.map(row => [row.syncId, row]));

            if (localRows.length !== rows.length) {
                return false;
            }

            for (const localRow of localRows) {
                const row = rowsById.get(String(localRow['sync_id']));
                const localCells = toLocalCells(descriptor, localRow);
                const cells = isDefined(row) ? yield* childApplyService.toBaseCells(descriptor, row, new Map()) : null;
                const isDifferent =
                    !isDefined(cells) ||
                    Object.entries(cells).some(([property, cell]) => !ignoredProperties.has(property) && localCells[property] !== cell);

                if (isDifferent) {
                    return false;
                }
            }

            return true;
        });

        const hasUnsentContent = Effect.fnUntraced(function* (
            localRows: readonly SyncLocalRowInterface[],
            { baseEntries, isGated }: ChildSyncContextInterface
        ) {
            return isGated && !(isDefined(baseEntries) && (yield* isSameContent(localRows, baseEntries)));
        });

        const isCategoryOnlyLocal = (localRows: readonly SyncLocalRowInterface[], serverRows: readonly SyncRowInterface[]): boolean =>
            localRows.some(row => row['category_source'] === userCategorySource && isDefined(row['category_id'])) &&
            !serverRows.some(row => row.values['categorySource'] === userCategorySource && row.references.some(isCategoryReference));

        const syncSet = Effect.fnUntraced(function* (
            serverRows: readonly SyncRowInterface[],
            localRows: readonly SyncLocalRowInterface[],
            context: ChildSyncContextInterface
        ) {
            const isUnsent = yield* hasUnsentContent(localRows, context);
            const localIds = new Set(localRows.map(row => `${String(row['sync_zone'])}|${String(row['sync_id'])}`));
            const decision = decideEntrySet({
                isUnsent,
                isContentEqual: isUnsent && (yield* isSameContent(localRows, serverRows)),
                isUploaded: context.isUploaded,
                isCategoryOnlyLocal: isCategoryOnlyLocal(localRows, serverRows),
                isSameIds: serverRows.length === localRows.length && serverRows.every(row => localIds.has(`${row.syncZone}|${row.syncId}`)),
                hasBase: isDefined(context.baseEntries)
            });

            if (decision === SyncEntrySetDecisionEnum.SERVER) {
                return yield* childApplyService.syncRows(entriesTable, serverRows, localRows, {
                    ...context,
                    isGated: false,
                    isAbsenceDeletion: true
                });
            }

            if (decision === SyncEntrySetDecisionEnum.MERGE) {
                return yield* childApplyService.syncRows(entriesTable, serverRows, localRows, {
                    ...context,
                    baseRows: new Map((context.baseEntries ?? []).map(row => [getSyncRowKey(entriesTable, row.syncId), row])),
                    isAbsenceDeletion: false
                });
            }

            return { isWritten: false, keptColumns: decision === SyncEntrySetDecisionEnum.LOCAL ? [entriesTable] : [] };
        });

        const makeSourceCopySync = (rows: readonly SyncRowInterface[], context: ChildSyncContextInterface) =>
            Effect.fnUntraced(function* (sourceId: number, sourceName: string, isNamed: boolean, isEntriesPending: boolean) {
                const storedRows = yield* loadStoredTransaction(sourceName);
                const isCopyChanged = !Equal.equals(findCopies(rows, sourceName), findCopies([...context.baseRows.values()], sourceName));

                if (isNotEmptyArray(findOwnEntries(storedRows)) && (isNamed || !isCopyChanged)) {
                    return false;
                }

                const baseEntries = yield* findBaseEntries(storedRows, sourceName);
                const localRows = yield* mergeRepository.findOwnedEntries(sourceId);
                const result = yield* syncSet(
                    rows.filter(row => context.resolutions.get(row)?.get(originalProperty) === sourceId),
                    localRows,
                    {
                        ...context,
                        baseEntries,
                        isUploaded: isNotEmptyArray(storedRows),
                        isGated: isEntriesPending || (context.isGated && isDefined(baseEntries))
                    }
                );

                return result.isWritten;
            });

        const syncCopies = Effect.fnUntraced(function* (
            rows: readonly SyncRowInterface[],
            merge: { readonly id: number; readonly name: string; readonly isNew: boolean },
            context: ChildSyncContextInterface
        ) {
            const sourceIds = new Set(rows.map(row => context.resolutions.get(row)?.get(originalProperty)).filter(isDefined));
            const mergeNames = new Set([merge.name, deriveTransactionLinkId(merge.name)]);
            const leftMergeIds: number[] = [];
            const syncSourceCopies = makeSourceCopySync(rows, context);
            let isWritten = false;

            for (const sourceId of sourceIds) {
                const source = yield* mergeRepository.findSource(sourceId, []);
                const isLinked = source?.parentId === merge.id;
                const isNamed = isDefined(source?.recordParent) && mergeNames.has(source.recordParent);
                const isRelinked =
                    isNamed && !isLinked && source.isUndone === 0 && source.isGone === 0 && (merge.isNew || !isDefined(source.parentId));

                if (isNamed && !isLinked && !isRelinked) {
                    leftMergeIds.push(merge.id);
                }

                if (isDefined(source) && (isLinked || isRelinked)) {
                    if (isRelinked) {
                        yield* repository.updateRow('transactions', sourceId, { consolidation_parent_transaction_id: merge.id });
                        yield* mergeRepository.forgetChange('consolidation_parent_transaction_id', [{ id: sourceId }]);
                        leftMergeIds.push(...[source.parentId].filter(isDefined));
                    }

                    const isSourceWritten = yield* syncSourceCopies(sourceId, source.syncId, isNamed, source.isEntriesPending === 1);

                    isWritten ||= isSourceWritten;
                }
            }

            return { isWritten, leftMergeIds };
        });

        return {
            findMergeName,
            findOwnEntries,
            loadBase: Effect.fn('SyncEntryApplyService.loadBase')(function* ({ sources, decoded }: SyncApplyUnitInterface) {
                const rows = yield* decodeStoredRecords(
                    sources.map(source => ({ syncZone: source.decoded.zone, syncId: source.decoded.recordName }))
                );

                const baseEntries = yield* findBaseEntries(rows, decoded.recordName);

                return {
                    baseRows: new Map(rows.map(row => [getSyncRowKey(row.tableName, row.syncId), row])),
                    baseEntries,
                    isUploaded: isNotEmptyArray(rows)
                };
            }),
            adopt: Effect.fn('SyncEntryApplyService.adopt')(function* (
                decoded: DecodedSyncRecordInterface,
                mergeRows: readonly SyncRowInterface[] | null
            ) {
                const mergeName = findMergeName(decoded.rows);

                if (!isDefined(mergeName) || isNotEmptyArray(findOwnEntries(decoded.rows))) {
                    return decoded;
                }

                const rows = mergeRows ?? (yield* loadStoredTransaction(mergeName));

                return { ...decoded, rows: [...decoded.rows, ...findCopies(rows, decoded.recordName)] };
            }),
            sync: Effect.fn('SyncEntryApplyService.sync')(function* (
                { decoded }: SyncApplyUnitInterface,
                parentLocalId: number,
                isNew: boolean,
                context: ChildSyncContextInterface
            ) {
                const serverRows = decoded.rows.filter(row => row.tableName === entriesTable);
                const ownRows = findOwnEntries(serverRows);
                const ownIds = new Set(ownRows);
                const localRows = yield* mergeRepository.findOwnedEntries(parentLocalId);
                const isElsewhere = isEmptyArray(ownRows) && isDefined(findMergeName(decoded.rows));
                const own = isElsewhere
                    ? { isWritten: false, keptColumns: (yield* hasUnsentContent(localRows, context)) ? [entriesTable] : [] }
                    : yield* syncSet(ownRows, localRows, context);
                const copied = yield* syncCopies(
                    serverRows.filter(row => !ownIds.has(row)),
                    { id: parentLocalId, name: decoded.recordName, isNew },
                    context
                );

                return { isWritten: own.isWritten || copied.isWritten, keptColumns: own.keptColumns, leftMergeIds: copied.leftMergeIds };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncEntryApplyService, SyncEntryApplyService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncMergeRepository.layer, SyncRecordRepository.layer, SyncChildApplyService.layer])
    );
}
