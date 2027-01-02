import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_HALF_FIELD,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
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
import { diffSyncCells } from '../utils/diff-sync-cells.util';
import { findOwnEntries } from '../utils/find-own-entries.util';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { readMovedField } from '../utils/read-moved-field.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { toLocalCells } from '../utils/to-local-cells.util';

import { SyncChildApplyService } from './sync-child-apply.service';
import { SyncEntryEditService } from './sync-entry-edit.service';
import { SyncMergeService } from './sync-merge.service';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { ChildSyncContextInterface } from '../interface/child-sync-context.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncMergeSourceInterface } from '../interface/sync-merge-source.interface';
import type { Db, DbError } from '@budgie/contracts';

export class SyncEntryApplyService extends Context.Service<SyncEntryApplyService>()('@budgie/cloud-sync/SyncEntryApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const mergeService = yield* SyncMergeService;
        const recordRepository = yield* SyncRecordRepository;
        const childApplyService = yield* SyncChildApplyService;
        const edits = yield* SyncEntryEditService;
        const entriesTable = 'transaction_entries';
        const originalProperty = 'originalTransactionId';
        const mergeParentProperty = 'consolidationParentTransactionId';
        const descriptor = SYNC_TABLE_DESCRIPTORS[entriesTable];

        const decodePayloads = (payloads: readonly (string | null)[]) =>
            Effect.forEach(
                payloads.filter(payload => !isNotEmptyString(readStoredMovedTo(payload))),
                payload =>
                    Effect.option(Schema.decodeEffect(SYNC_JSON_UNKNOWN_SCHEMA)(payload ?? '').pipe(Effect.andThen(decodeSyncRecord)))
            ).pipe(Effect.map(Arr.getSomes));

        const readDeletedHalf = (payload: string | null) =>
            readMovedField(Option.getOrNull(Schema.decodeOption(SYNC_JSON_UNKNOWN_SCHEMA)(payload ?? '')), SYNC_DELETED_HALF_FIELD);

        const keysOf = (...names: readonly string[]) =>
            [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].flatMap(syncZone => names.map(syncId => ({ syncZone, syncId })));

        const loadStoredRecords = Effect.fnUntraced(function* (
            keys: readonly { readonly syncZone: string; readonly syncId: string }[],
            isDeletedHalfKept: boolean
        ) {
            const records = yield* recordRepository.findByKeys(keys);
            const payloads = records.map(({ payload }) => payload);
            const names = new Set(records.map(({ syncId }) => syncId));
            const stored = yield* decodePayloads(payloads);
            const linkIds = stored.map(({ linkId }) => linkId).filter(isDefined);
            const halfRecords = yield* recordRepository.findByKeys(keysOf(...linkIds.filter(linkId => !names.has(linkId))));
            const halves = yield* decodePayloads(halfRecords.map(({ payload }) => payload));
            const known = [...stored, ...halves];
            const isWhole = linkIds.every(linkId => known.some(({ recordName }) => recordName === linkId));
            const deletedHalves =
                isWhole || !isDeletedHalfKept ? [] : yield* decodePayloads(payloads.map(readDeletedHalf).filter(isDefined));

            return joinSplitTransactions([...known, ...deletedHalves]);
        });

        const loadStoredRows = (...args: Parameters<typeof loadStoredRecords>) =>
            loadStoredRecords(...args).pipe(Effect.map(({ joined, unmatched }) => [...joined, ...unmatched].flatMap(({ rows }) => rows)));

        const loadStoredTransaction = (name: string, isDeletedHalfKept = true) =>
            loadStoredRows(keysOf(name, deriveTransactionLinkId(name)), isDeletedHalfKept);

        const findCopies = (rows: readonly SyncRowInterface[], sourceName: string): SyncRowInterface[] => {
            const copies = rows.filter(
                row =>
                    row.tableName === entriesTable &&
                    row.references.some(({ column, key }) => column === originalProperty && key === sourceName)
            );

            return Arr.dedupeWith(copies, (left, right) => left.syncId === right.syncId).map(row => ({
                ...row,
                references: row.references
                    .filter(({ column }) => column !== originalProperty)
                    .map(reference => (reference.column === 'transactionId' ? { ...reference, key: sourceName } : reference))
            }));
        };

        const findMergeReference = (rows: readonly SyncRowInterface[]) =>
            rows
                .filter(row => row.tableName === 'transactions')
                .flatMap(row => row.references)
                .find(({ column }) => column === mergeParentProperty);

        const findMergeName = (rows: readonly SyncRowInterface[]): string | null => findMergeReference(rows)?.key ?? null;

        const isInMerge = Effect.fnUntraced(function* ({ rows, zone, recordName }: DecodedSyncRecordInterface) {
            const reference = findMergeReference(rows);
            const mergeId = isDefined(reference) ? yield* childApplyService.resolveReference(reference, zone, new Map()) : null;
            const source = yield* repository.findRow('transactions', zone, recordName);

            return isDefined(mergeId) && source?.['consolidation_parent_transaction_id'] === mergeId;
        });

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

        const isHeld = (localRows: readonly SyncLocalRowInterface[]): boolean =>
            localRows.some(row => isDefined(row['original_transaction_id']));

        const settleUnlistedSources = Effect.fnUntraced(function* (
            rows: readonly SyncRowInterface[],
            remaining: readonly SyncRowInterface[],
            { recordName: mergeName, zone }: Pick<DecodedSyncRecordInterface, 'recordName' | 'zone'>
        ) {
            const originalsOf = (each: readonly SyncRowInterface[]) =>
                new Map(
                    each.flatMap(row => row.references.filter(({ column }) => column === originalProperty)).map(item => [item.key, item])
                );
            const kept = originalsOf(remaining);

            for (const [name, original] of originalsOf(rows)) {
                const sourceId = kept.has(name) ? null : yield* childApplyService.resolveReference(original, zone, new Map());

                if (isDefined(sourceId)) {
                    const localRows = yield* mergeRepository.findOwnedEntries(sourceId);
                    const isEdited = yield* edits.isUnsent(localRows, {
                        isGated: isNotEmptyArray(localRows),
                        baseEntries: findCopies(rows, name)
                    });

                    if (isEdited) {
                        const kept = yield* recordRepository.keepEntriesOf(sourceId, [mergeName, deriveTransactionLinkId(mergeName)]);

                        yield* isNotEmptyArray(kept) ? mergeRepository.queueEntries(sourceId) : Effect.void;
                    } else {
                        yield* mergeRepository.forgetChanges([entriesTable], [{ id: sourceId }]);
                    }
                }
            }
        });

        const isLiveTransfer = (rows: readonly SyncRowInterface[]) =>
            isNotEmptyArray(rows) &&
            rows[0].values['type'] === TransactionTypeEnum.TRANSFER &&
            !isDefined(rows[0].values['deletedAt']) &&
            !isDefined(rows[0].values['consolidationType']) &&
            !isDefined(findMergeName(rows));

        const isSharedTransfer = ({ zone, rows, linkId }: DecodedSyncRecordInterface) =>
            zone === HOUSEHOLD_SYNC_ZONE && !isDefined(linkId) && isLiveTransfer(rows);

        const loadMovedEntries = Effect.fnUntraced(function* (name: string) {
            const linkId = deriveTransactionLinkId(name);
            const personal = { syncZone: PERSONAL_SYNC_ZONE, syncId: name };
            const shared = { syncZone: HOUSEHOLD_SYNC_ZONE, syncId: linkId };
            const { joined } = yield* loadStoredRecords([personal, shared], true);
            const home = joined.find(
                ({ zone, recordName, recordType }) =>
                    zone === PERSONAL_SYNC_ZONE && recordName === name && recordType === SyncRecordTypeEnum.TRANSACTION
            );

            if (!isDefined(home) || !isLiveTransfer(home.rows)) {
                return null;
            }

            const entries = findOwnEntries(home.rows);
            const sides = entries.filter(row => row.values['type'] !== TransactionEntryTypeEnum.FEE);
            const isWhole = !isDefined(home.linkId) && home.legCount === 0;
            const isSplit = home.linkId === linkId && home.legCount === 1 && sides.length === 2 && sides[0].syncZone !== sides[1].syncZone;

            return isWhole || isSplit
                ? { entries: yield* edits.toEntryCells(entries), externalId: home.rows[0].values['externalId'] }
                : null;
        });

        const syncSet = Effect.fnUntraced(function* (
            serverRows: readonly SyncRowInterface[],
            localRows: readonly SyncLocalRowInterface[],
            context: ChildSyncContextInterface,
            movedName: string | null = null
        ) {
            const localIds = new Set(localRows.map(row => `${String(row['sync_zone'])}|${String(row['sync_id'])}`));
            const local = localRows.map(row => toLocalCells(descriptor, row));
            const server = yield* edits.toEntryCells(serverRows);
            const isSameIds =
                serverRows.length === localRows.length && serverRows.every(row => localIds.has(`${row.syncZone}|${row.syncId}`));
            const base = isDefined(context.baseEntries) ? yield* edits.toEntryCells(context.baseEntries) : null;
            const stored =
                isDefined(base) && isDefined(movedName)
                    ? { entries: base, externalId: context.baseRows.get(getSyncRowKey('transactions', movedName))?.values['externalId'] }
                    : null;
            const transfer = isSameIds && isDefined(movedName) ? (stored ?? (yield* loadMovedEntries(movedName))) : null;
            const moved = isDefined(transfer)
                ? yield* mergeService.findOppositeMove(transfer.entries, local, server, transfer.externalId)
                : null;

            if (isDefined(moved)) {
                for (const row of moved) {
                    const index = local.findIndex(entry => entry['syncId'] === row['syncId']);

                    yield* repository.updateRow(entriesTable, localRows[index].localRowId, diffSyncCells(descriptor, row, local[index]));
                }

                return { isWritten: true, keptColumns: [entriesTable] };
            }

            const cells = { base, local, server, isSameIds };
            const {
                isWritten,
                isSameCurrency,
                isPending,
                isMergeOnly = false
            } = yield* edits.reconcileMove(cells, localRows, serverRows, context);

            if (isWritten) {
                return { isWritten, keptColumns: [entriesTable] };
            }

            const { decision: choice, overlay } = decideEntrySet({
                ...cells,
                isSameCurrency,
                isPending,
                isUploaded: context.isUploaded,
                isMoved: context.isMoved
            });
            const decision = isMergeOnly && choice === SyncEntrySetDecisionEnum.LOCAL ? SyncEntrySetDecisionEnum.SERVER : choice;
            const result =
                decision === SyncEntrySetDecisionEnum.LOCAL
                    ? { isWritten: false, keptColumns: [entriesTable] }
                    : yield* childApplyService.syncRows(entriesTable, serverRows, localRows, {
                          ...context,
                          isGated: decision === SyncEntrySetDecisionEnum.MERGE,
                          baseRows: new Map((context.baseEntries ?? []).map(row => [getSyncRowKey(entriesTable, row.syncId), row]))
                      });

            const isServerSet = decision === SyncEntrySetDecisionEnum.SERVER;
            const overlaid = Object.entries(overlay).map(([property, cell]) => [getSyncColumnName(descriptor, property), cell] as const);
            const row =
                isNotEmptyArray(overlaid) && isServerSet
                    ? yield* repository.findRow(entriesTable, serverRows[0].syncZone, serverRows[0].syncId)
                    : localRows.at(0);

            if (isEmptyArray(overlaid) || !isDefined(row)) {
                return result;
            }

            yield* repository.updateRow(entriesTable, row.localRowId, Object.fromEntries(overlaid));

            return { isWritten: true, keptColumns: isServerSet ? [entriesTable] : result.keptColumns };
        });

        const returnCopy = Effect.fnUntraced(function* (
            rows: readonly SyncRowInterface[],
            sourceId: number,
            { syncId }: SyncMergeSourceInterface
        ) {
            const storedRows = yield* loadStoredTransaction(syncId);

            if (isNotEmptyArray(findOwnEntries(storedRows))) {
                return [];
            }

            const copies = findCopies(rows, syncId);
            const { resolutions } = yield* childApplyService.preResolveRows(copies, new Set());

            const before = yield* mergeRepository.findAccountIds([sourceId]);
            const localRows = yield* mergeRepository.findOwnedEntries(sourceId);
            const baseEntries = yield* findBaseEntries(storedRows, syncId);

            yield* syncSet(copies, localRows, {
                resolutions,
                unitIds: new Map(),
                baseRows: new Map(),
                baseEntries,
                isUploaded: true,
                isHalfReturning: false,
                isGated: true,
                isMoved: true,
                isParentTimingUnchanged: false
            });

            return [...before, ...(yield* mergeRepository.findAccountIds([sourceId]))];
        });

        const relate = (
            source: SyncMergeSourceInterface | null,
            merge: { readonly id: number; readonly name: string; readonly isNew: boolean }
        ) => {
            const isLinked = source?.parentId === merge.id;
            const isNamed = [merge.name, deriveTransactionLinkId(merge.name)].some(name => name === source?.recordParent);
            const isKept = source?.isUndone === 0 && source.isGone === 0;
            const isRelinked = isNamed && !isLinked && isKept && (merge.isNew || !isDefined(source.parentId));

            return { isLinked, isNamed, isRelinked, canAlign: isLinked && isNamed && isKept && source.isAccountPending === 0 };
        };

        const relink = Effect.fnUntraced(function* (sourceId: number, mergeId: number) {
            yield* repository.updateRow('transactions', sourceId, { consolidation_parent_transaction_id: mergeId });
            yield* mergeRepository.forgetChanges(['consolidation_parent_transaction_id'], [{ id: sourceId }]);
        });

        const syncCopies = Effect.fnUntraced(function* (
            rows: readonly SyncRowInterface[],
            merge: { readonly id: number; readonly name: string; readonly isNew: boolean },
            context: ChildSyncContextInterface
        ) {
            const sourceIds = new Set(rows.map(row => context.resolutions.get(row)?.get(originalProperty)).filter(isDefined));
            const leftMergeIds: number[] = [];
            const accountIds: number[] = [];
            const baseRows = [...context.baseRows.values()];
            const keptColumns: string[] = [];
            let isWritten = false;

            for (const sourceId of sourceIds) {
                const source = yield* mergeRepository.findSource(sourceId, []);
                const { isLinked, isNamed, isRelinked, canAlign } = relate(source, merge);

                if (isNamed && !isLinked && !isRelinked) {
                    leftMergeIds.push(merge.id);
                }

                if (isDefined(source) && isNamed && !isLinked && source.isUndone === 1) {
                    const returned = yield* returnCopy(rows, sourceId, source);

                    accountIds.push(...returned);
                }

                if (isDefined(source) && (isLinked || isRelinked)) {
                    if (isRelinked) {
                        yield* relink(sourceId, merge.id);
                        leftMergeIds.push(...[source.parentId].filter(isDefined));
                    }

                    const storedRows = yield* loadStoredTransaction(source.syncId);
                    const isCopyChanged = !Equal.equals(findCopies(rows, source.syncId), findCopies(baseRows, source.syncId));

                    if (isEmptyArray(findOwnEntries(storedRows)) || (!isNamed && isCopyChanged)) {
                        const baseEntries = yield* findBaseEntries(storedRows, source.syncId);
                        const localRows = yield* mergeRepository.findOwnedEntries(sourceId);
                        const copies = rows.filter(row => context.resolutions.get(row)?.get(originalProperty) === sourceId);
                        const before = yield* mergeRepository.findAccountIds([sourceId]);
                        const result = yield* syncSet(copies, localRows, {
                            ...context,
                            baseEntries,
                            isUploaded: isNotEmptyArray(storedRows),
                            isMoved: source.isAccountPending === 1,
                            isGated: source.isEntriesPending === 1 || (context.isGated && isDefined(baseEntries))
                        });

                        if (result.isWritten && canAlign && copies.every(row => row.syncZone === PERSONAL_SYNC_ZONE)) {
                            yield* mergeRepository.alignAccounts(sourceId, true);
                        }

                        isWritten ||= result.isWritten;
                        accountIds.push(...(result.isWritten ? before : []));
                        keptColumns.push(...result.keptColumns);
                    }
                }
            }

            return { isWritten: isWritten || isNotEmptyArray(accountIds), leftMergeIds, accountIds, keptColumns };
        });

        return {
            findMergeName,
            isSharedTransfer,
            canKeepAccountMove: Effect.fn('SyncEntryApplyService.canKeepAccountMove')(function* (
                decoded: DecodedSyncRecordInterface,
                localId: number
            ) {
                if (!isSharedTransfer(decoded)) {
                    return false;
                }

                const localRows = yield* mergeRepository.findOwnedEntries(localId);
                const base = isHeld(localRows) ? null : yield* loadMovedEntries(decoded.recordName);

                if (!isDefined(base)) {
                    return false;
                }

                const server = yield* edits.toEntryCells(findOwnEntries(decoded.rows));
                const local = localRows.map(row => toLocalCells(descriptor, row));
                const moved = yield* mergeService.findOppositeMove(base.entries, local, server, base.externalId);

                return isDefined(moved);
            }),
            forgetCopiesOf: Effect.fn('SyncEntryApplyService.forgetCopiesOf')(function* (name: string, zone: string) {
                const rows = yield* loadStoredTransaction(name);

                yield* settleUnlistedSources(rows, [], { recordName: name, zone });
            }),
            loadBase: Effect.fn('SyncEntryApplyService.loadBase')(function* (
                { sources, decoded }: SyncApplyUnitInterface,
                isLocalHalf: boolean
            ) {
                const isHalfReturning =
                    isLocalHalf &&
                    sources.some(
                        source =>
                            source.decoded.recordType === SyncRecordTypeEnum.TRANSACTION_LEG &&
                            source.decoded.recordName !== decoded.recordName
                    );
                const rows = yield* loadStoredRows(
                    sources.map(source => ({ syncZone: source.decoded.zone, syncId: source.decoded.recordName })),
                    !isHalfReturning
                );
                const ownRows = rows.filter(({ syncZone }) => !isHalfReturning || syncZone === decoded.zone);
                const baseEntries = yield* findBaseEntries(ownRows, decoded.recordName);

                return {
                    baseRows: new Map(rows.map(row => [getSyncRowKey(row.tableName, row.syncId), row])),
                    baseEntries,
                    isUploaded: isNotEmptyArray(rows),
                    isHalfReturning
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
                const isComplete =
                    isNotEmptyArray(findOwnEntries(decoded.rows)) || (!isDefined(waitingRows) && (yield* isInMerge(decoded)));
                const rows = isComplete
                    ? decoded.rows
                    : [...decoded.rows, ...findCopies(waitingRows ?? (yield* loadStoredTransaction(mergeName, false)), decoded.recordName)];
                const isSeparated = isDefined(waitingRows) && isNotEmptyArray(findOwnEntries(rows));

                return {
                    ...decoded,
                    rows: isSeparated
                        ? rows.map(row => ({ ...row, references: row.references.filter(({ column }) => column !== mergeParentProperty) }))
                        : rows
                };
            }),
            returnCopies: Effect.fn('SyncEntryApplyService.returnCopies')(function* ({ rows, zone }: DecodedSyncRecordInterface) {
                const originals = new Map(
                    rows
                        .flatMap(row => row.references)
                        .filter(({ column }) => column === originalProperty)
                        .map(reference => [reference.key, reference] as const)
                );
                const unitKeys = new Set(rows.map(row => getSyncRowKey(row.tableName, row.syncId)));
                const { missing } = yield* childApplyService.preResolveRows(
                    rows.filter(row => row.tableName === entriesTable),
                    unitKeys
                );
                const accountIds: number[] = [];

                if (isDefined(missing) && originals.size > 0) {
                    return { missing, isWritten: false, accountIds };
                }

                for (const original of originals.values()) {
                    const sourceId = yield* childApplyService.resolveReference(original, zone, new Map());
                    const source = isDefined(sourceId) ? yield* mergeRepository.findSource(sourceId, []) : null;

                    if (isDefined(sourceId) && isDefined(source)) {
                        const returned = yield* returnCopy(rows, sourceId, source);

                        accountIds.push(...returned);
                    }
                }

                return { missing: null, isWritten: isNotEmptyArray(accountIds), accountIds };
            }),
            sync: Effect.fn('SyncEntryApplyService.sync')(function* (
                unit: SyncApplyUnitInterface,
                parentLocalId: number,
                isNew: boolean,
                context: ChildSyncContextInterface & { readonly isFromPersonal: boolean }
            ) {
                const { decoded } = unit;
                const serverRows = decoded.rows.filter(row => row.tableName === entriesTable);
                const localRows = yield* mergeRepository.findOwnedEntries(parentLocalId);
                const localIds = new Set(localRows.map(row => row['sync_id']));
                const isReturned = (row: SyncRowInterface): boolean =>
                    context.isHalfReturning && row.syncZone !== decoded.zone && !localIds.has(row.syncId);
                const everyOwnRow = findOwnEntries(serverRows);
                const ownRows = everyOwnRow.filter(row => !isReturned(row));
                const ownIds = new Set(everyOwnRow);
                const isElsewhere = isEmptyArray(ownRows) && isDefined(findMergeName(decoded.rows));
                const baseRows = [...context.baseRows.values()];
                yield* settleUnlistedSources(baseRows, serverRows, decoded);

                const isMovedTransfer =
                    context.isGated &&
                    !isHeld(localRows) &&
                    isSharedTransfer(decoded) &&
                    (context.isUploaded ? isDefined(context.baseEntries) && isLiveTransfer(baseRows) : context.isFromPersonal);
                const isRestored = isNew && isNotEmptyArray(ownRows) && (yield* edits.restoreEdit(unit, ownRows, parentLocalId));
                const own =
                    isRestored || isElsewhere
                        ? {
                              isWritten: isRestored,
                              keptColumns: isElsewhere && (yield* edits.isUnsent(localRows, context)) ? [entriesTable] : []
                          }
                        : yield* syncSet(
                              ownRows,
                              localRows,
                              {
                                  ...context,
                                  isGated: context.isGated || (isDefined(context.baseEntries) && isHeld(localRows))
                              },
                              isMovedTransfer ? decoded.recordName : null
                          );
                const returned = yield* childApplyService.syncRows(entriesTable, everyOwnRow.filter(isReturned), [], {
                    ...context,
                    isGated: false,
                    baseRows: new Map()
                });
                const copied = yield* syncCopies(
                    serverRows.filter(row => !ownIds.has(row)),
                    { id: parentLocalId, name: decoded.recordName, isNew },
                    context
                );

                return {
                    ...copied,
                    isWritten: own.isWritten || returned.isWritten || copied.isWritten,
                    keptColumns: [...own.keptColumns, ...copied.keptColumns]
                };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncEntryApplyService, SyncEntryApplyService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncMergeRepository.layer,
            SyncRecordRepository.layer,
            SyncChildApplyService.layer,
            SyncEntryEditService.layer,
            SyncMergeService.layer
        ])
    );
}
