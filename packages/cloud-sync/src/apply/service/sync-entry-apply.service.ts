import { CategorySourceEnum, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncRecordRepository } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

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
import type { SyncCellType } from '../type/sync-cell.type';
import type { Db, DbError } from '@budgie/contracts';

export class SyncEntryApplyService extends Context.Service<SyncEntryApplyService>()('@budgie/cloud-sync/SyncEntryApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const recordRepository = yield* SyncRecordRepository;
        const childApplyService = yield* SyncChildApplyService;
        const entriesTable = 'transaction_entries';
        const originalProperty = 'originalTransactionId';
        const mergeParentProperty = 'consolidationParentTransactionId';
        const userCategorySource: string = CategorySourceEnum.USER;
        const ignoredProperties = new Set(['syncId', originalProperty, 'baseInstrumentId', 'baseExchangeRate', 'baseAmount']);
        const isCategoryReference = ({ column }: SyncRowReferenceInterface): boolean => column === 'categoryId';

        const decodeStoredRecords = Effect.fnUntraced(function* (keys: Parameters<typeof recordRepository.findByKeys>[0]) {
            const stored = yield* recordRepository.findByKeys(keys);
            const records = yield* Effect.forEach(
                stored.filter(({ payload }) => !isNotEmptyString(readStoredMovedTo(payload))),
                ({ payload }) =>
                    Effect.option(Schema.decodeEffect(SYNC_JSON_UNKNOWN_SCHEMA)(payload ?? '').pipe(Effect.andThen(decodeSyncRecord)))
            );
            const { joined, unmatched } = joinSplitTransactions(Arr.getSomes(records));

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
                .find(({ column }) => column === mergeParentProperty)?.key ?? null;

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

        const categoryProperties = new Set(['categoryId', 'categorySource']);

        const toContent = (sets: readonly Readonly<Record<string, SyncCellType>>[]): string[] =>
            sets
                .map(cells =>
                    JSON.stringify(
                        Object.entries(cells)
                            .filter(([property]) => !ignoredProperties.has(property) && !categoryProperties.has(property))
                            .sort(([left], [right]) => left.localeCompare(right))
                    )
                )
                .sort();

        const toEntryCells = (rows: readonly SyncRowInterface[]) =>
            Effect.forEach(rows, row => childApplyService.toBaseCells(SYNC_TABLE_DESCRIPTORS[entriesTable], row, new Map()));

        const findRecategorised = Effect.fnUntraced(function* (
            serverRows: readonly SyncRowInterface[],
            localRows: readonly SyncLocalRowInterface[],
            { baseEntries }: ChildSyncContextInterface
        ) {
            if (!isDefined(baseEntries)) {
                return { isHere: false, isThere: false, server: [] };
            }

            const server = yield* toEntryCells(serverRows);
            const baseCells = yield* toEntryCells(baseEntries);
            const base = toContent(baseCells);
            const local = localRows.map(row => toLocalCells(SYNC_TABLE_DESCRIPTORS[entriesTable], row));

            const isLocalSame = Equal.equals(toContent(local), base);
            const isServerSame = Equal.equals(toContent(server), base);

            return { isHere: isLocalSame && !isServerSame, isThere: isServerSame && !isLocalSame, server };
        });

        const carryCategory = Effect.fnUntraced(function* (
            zone: unknown,
            syncId: unknown,
            { categoryId, categorySource }: Readonly<Record<string, SyncCellType>>
        ) {
            const row = yield* repository.findRow(entriesTable, String(zone), String(syncId));

            if (isDefined(row)) {
                yield* repository.updateRow(entriesTable, row.localRowId, {
                    category_id: categoryId,
                    category_source: categorySource
                });
            }
        });

        const syncSet = Effect.fnUntraced(function* (
            serverRows: readonly SyncRowInterface[],
            localRows: readonly SyncLocalRowInterface[],
            context: ChildSyncContextInterface
        ) {
            const isUnsent = yield* hasUnsentContent(localRows, context);
            const localIds = new Set(localRows.map(row => `${String(row['sync_zone'])}|${String(row['sync_id'])}`));
            const recategorised = yield* findRecategorised(serverRows, localRows, context);
            const isSingle = serverRows.length === 1 && localRows.length === 1;
            const decision = decideEntrySet({
                isUnsent,
                isContentEqual: isUnsent && (yield* isSameContent(localRows, serverRows)),
                isUploaded: context.isUploaded,
                isCategoryOnlyLocal: isCategoryOnlyLocal(localRows, serverRows),
                isSameIds: serverRows.length === localRows.length && serverRows.every(row => localIds.has(`${row.syncZone}|${row.syncId}`)),
                hasBase: isDefined(context.baseEntries),
                isOnlyRecategorisedHere: recategorised.isHere
            });

            if (decision === SyncEntrySetDecisionEnum.SERVER || decision === SyncEntrySetDecisionEnum.MERGE) {
                const result = yield* childApplyService.syncRows(entriesTable, serverRows, localRows, {
                    ...context,
                    isGated: decision === SyncEntrySetDecisionEnum.MERGE,
                    baseRows: new Map((context.baseEntries ?? []).map(row => [getSyncRowKey(entriesTable, row.syncId), row]))
                });

                if (decision !== SyncEntrySetDecisionEnum.SERVER || !isUnsent || !recategorised.isHere || !isSingle) {
                    return result;
                }

                const [{ syncZone, syncId }] = serverRows;

                yield* carryCategory(syncZone, syncId, toLocalCells(SYNC_TABLE_DESCRIPTORS[entriesTable], localRows[0]));

                return { isWritten: true, keptColumns: [entriesTable] };
            }

            if (decision === SyncEntrySetDecisionEnum.LOCAL && recategorised.isThere && isSingle) {
                yield* carryCategory(localRows[0]['sync_zone'], localRows[0]['sync_id'], recategorised.server[0]);

                return { isWritten: true, keptColumns: [entriesTable] };
            }

            return { isWritten: false, keptColumns: decision === SyncEntrySetDecisionEnum.LOCAL ? [entriesTable] : [] };
        });

        const syncCopies = Effect.fnUntraced(function* (
            rows: readonly SyncRowInterface[],
            merge: { readonly id: number; readonly name: string; readonly isNew: boolean },
            context: ChildSyncContextInterface
        ) {
            const sourceIds = new Set(rows.map(row => context.resolutions.get(row)?.get(originalProperty)).filter(isDefined));
            const mergeNames = new Set([merge.name, deriveTransactionLinkId(merge.name)]);
            const leftMergeIds: number[] = [];
            const baseRows = [...context.baseRows.values()];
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

                    const storedRows = yield* loadStoredTransaction(source.syncId);
                    const isCopyChanged = !Equal.equals(findCopies(rows, source.syncId), findCopies(baseRows, source.syncId));

                    if (isEmptyArray(findOwnEntries(storedRows)) || (!isNamed && isCopyChanged)) {
                        const baseEntries = yield* findBaseEntries(storedRows, source.syncId);
                        const localRows = yield* mergeRepository.findOwnedEntries(sourceId);
                        const copies = rows.filter(row => context.resolutions.get(row)?.get(originalProperty) === sourceId);
                        const result = yield* syncSet(copies, localRows, {
                            ...context,
                            baseEntries,
                            isUploaded: isNotEmptyArray(storedRows),
                            isGated: source.isEntriesPending === 1 || (context.isGated && isDefined(baseEntries))
                        });

                        isWritten ||= result.isWritten;
                    }
                }
            }

            return { isWritten, leftMergeIds };
        });

        return {
            findMergeName,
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
                findWaitingMerge: (name: string) => Effect.Effect<readonly SyncRowInterface[] | null, DbError, Db>
            ) {
                const mergeName = findMergeName(decoded.rows);

                if (!isDefined(mergeName)) {
                    return decoded;
                }

                const waitingRows = yield* findWaitingMerge(mergeName);
                const rows = isNotEmptyArray(findOwnEntries(decoded.rows))
                    ? decoded.rows
                    : [...decoded.rows, ...findCopies(waitingRows ?? (yield* loadStoredTransaction(mergeName)), decoded.recordName)];
                const isSeparated = isDefined(waitingRows) && isNotEmptyArray(findOwnEntries(rows));

                return {
                    ...decoded,
                    rows: isSeparated
                        ? rows.map(row => ({ ...row, references: row.references.filter(({ column }) => column !== mergeParentProperty) }))
                        : rows
                };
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
