import {
    Db,
    DbError,
    PERSONAL_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    TransactionTypeEnum,
    YieldKindEnum,
    normalizeYieldFields
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { readChangedColumns } from '../../outbox/utils/read-changed-columns.util';
import { SYNC_ADD_ONLY_CHILD_TABLES } from '../constant/sync-add-only-child-tables.constant';
import { SYNC_AUTHORSHIP_COLUMNS } from '../constant/sync-authorship-columns.constant';
import { SYNC_SEARCH_TITLE_TABLES, SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { diffSyncCells } from '../utils/diff-sync-cells.util';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
import { mergeSyncRow } from '../utils/merge-sync-row.util';
import { normalizeSyncCell } from '../utils/normalize-sync-cell.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { toLocalCells } from '../utils/to-local-cells.util';
import { toServerCells } from '../utils/to-server-cells.util';

import { SyncChildApplyService } from './sync-child-apply.service';
import { SyncEntryApplyService } from './sync-entry-apply.service';
import { SyncMergeService } from './sync-merge.service';

import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncTableDescriptorInterface } from '../../mapping/interface/sync-table-descriptor.interface';
import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncUnitOutcomeInterface } from '../interface/sync-unit-outcome.interface';
import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncOutboxEntityInterface } from '@budgie/contracts';

export class SyncApplyUnitService extends Context.Service<SyncApplyUnitService>()('@budgie/cloud-sync/SyncApplyUnitService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const childApplyService = yield* SyncChildApplyService;
        const entryApplyService = yield* SyncEntryApplyService;
        const recordRepository = yield* SyncRecordRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const mergeService = yield* SyncMergeService;
        const entriesTable = 'transaction_entries';

        const yieldKindProperty = 'yieldKind';
        const yieldSourceProperty = 'yieldSourceAccountId';
        const isTransactionType = Schema.is(Schema.Enum(TransactionTypeEnum));
        const isYieldKind = Schema.is(Schema.Enum(YieldKindEnum));

        const normalizeIncomingTransactionRow = (row: SyncRowInterface): SyncRowInterface => {
            const { type, yieldKind } = row.values;
            const sourceReference = row.references.find(reference => reference.column === yieldSourceProperty) ?? null;
            const normalized = normalizeYieldFields(
                isTransactionType(type) ? type : TransactionTypeEnum.TRANSFER,
                isYieldKind(yieldKind) ? yieldKind : null,
                sourceReference
            );

            return {
                ...row,
                values: { ...row.values, [yieldKindProperty]: normalized.yieldKind },
                references: row.references.filter(
                    reference => reference.column !== yieldSourceProperty || reference.key === normalized.yieldSourceAccountId?.key
                )
            };
        };

        const normalizeIncomingYield = (decoded: SyncApplyUnitInterface['decoded']): SyncApplyUnitInterface['decoded'] =>
            decoded.recordType === SyncRecordTypeEnum.TRANSACTION
                ? {
                      ...decoded,
                      rows: decoded.rows.map(row => (row.tableName === 'transactions' ? normalizeIncomingTransactionRow(row) : row))
                  }
                : decoded;

        const keepLocalYieldCells = Effect.fnUntraced(function* (
            recordType: SyncRecordTypeEnum,
            server: Readonly<Record<string, SyncCellType>>,
            local: Readonly<Record<string, SyncCellType>>,
            zone: string
        ) {
            const { type, yieldKind: serverKind, yieldSourceAccountId: serverSource } = server;

            if (recordType !== SyncRecordTypeEnum.TRANSACTION || !isTransactionType(type)) {
                return server;
            }

            const { yieldKind: localKind, yieldSourceAccountId: localSource } = local;
            const storedKind = isYieldKind(localKind) ? localKind : null;
            const incomingSource = isNumber(serverSource) ? serverSource : null;
            const storedSource = isNumber(localSource) ? localSource : null;
            const candidateSource = incomingSource ?? storedSource;
            const isSourceInZone = isDefined(candidateSource) && (yield* repository.isAccountInZone(candidateSource, zone));

            return {
                ...server,
                ...normalizeYieldFields(type, isYieldKind(serverKind) ? serverKind : storedKind, isSourceInZone ? candidateSource : null)
            };
        });

        const normalizeMergedYield = (
            recordType: SyncRecordTypeEnum,
            merged: Readonly<Record<string, SyncCellType>>
        ): Readonly<Record<string, SyncCellType>> => {
            const { type, yieldKind, yieldSourceAccountId } = merged;

            return recordType === SyncRecordTypeEnum.TRANSACTION && isTransactionType(type)
                ? { ...merged, ...normalizeYieldFields(type, isYieldKind(yieldKind) ? yieldKind : null, yieldSourceAccountId ?? null) }
                : merged;
        };

        const refundMarkerProperty = 'refundAutoPairDisabled';

        const mergeParentProperty = 'consolidationParentTransactionId';

        const raiseRefundMarker = (
            recordType: SyncRecordTypeEnum,
            local: Readonly<Record<string, SyncCellType>>,
            merged: Readonly<Record<string, SyncCellType>>
        ): Readonly<Record<string, SyncCellType>> =>
            recordType === SyncRecordTypeEnum.TRANSACTION && local[refundMarkerProperty] === 1 && merged[refundMarkerProperty] !== 1
                ? { ...merged, [refundMarkerProperty]: 1 }
                : merged;

        const resolveKeptColumns = (
            hasOutbox: boolean,
            kept: readonly string[],
            isRefundMarkerMissingOnServer: boolean,
            descriptor: SyncTableDescriptorInterface
        ): string[] | null => {
            const markerColumns = [
                ...(isRefundMarkerMissingOnServer ? [getSyncColumnName(descriptor, refundMarkerProperty)] : []),
                ...kept.filter(column => SYNC_ADD_ONLY_CHILD_TABLES.has(column))
            ];

            if (hasOutbox) {
                return [...new Set([...kept, ...markerColumns])].sort();
            }

            return isNotEmptyArray(markerColumns) ? markerColumns : null;
        };

        const jsonRecord = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.fromJsonString);

        const redirectToZone = Effect.fnUntraced(function* (item: SyncApplyItemInterface, zone: string) {
            const envelope = Option.getOrElse(Schema.decodeOption(jsonRecord)(item.envelopeJson), () => ({}));
            const envelopeJson = yield* stringifySyncJson({ ...envelope, zone });

            return {
                ...item,
                decoded: { ...item.decoded, zone, rows: item.decoded.rows.map(row => ({ ...row, syncZone: zone })) },
                envelopeJson
            } satisfies SyncApplyItemInterface;
        });

        const rezoneMovedRow = Effect.fnUntraced(function* (unit: SyncApplyUnitInterface) {
            const { decoded, movedFrom } = unit;

            if (!isNotEmptyString(movedFrom)) {
                return;
            }

            const parentTable = SYNC_RECORD_DEFINITIONS[decoded.recordType].parent.tableName;
            const existing = yield* repository.findRow(parentTable, decoded.zone, decoded.recordName);
            const source = isDefined(existing) ? null : yield* repository.findRow(parentTable, movedFrom, decoded.recordName);

            if (!isDefined(source)) {
                return;
            }

            yield* repository.updateRow(parentTable, source.localRowId, { sync_zone: decoded.zone });

            for (const tableName of new Set(
                SYNC_RECORD_DEFINITIONS[decoded.recordType].children.map(child => child.descriptor.tableName)
            )) {
                const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
                const incomingIds = new Set(decoded.rows.filter(row => row.tableName === tableName).map(row => row.syncId));
                const localRows = yield* repository.findChildren(
                    tableName,
                    getSyncColumnName(descriptor, descriptor.parentLink?.property ?? ''),
                    source.localRowId
                );

                for (const localRow of localRows.filter(
                    candidate => SYNC_ADD_ONLY_CHILD_TABLES.has(tableName) || incomingIds.has(String(candidate['sync_id']))
                )) {
                    yield* repository.updateRow(tableName, localRow.localRowId, { sync_zone: decoded.zone });
                }
            }
        });

        const absorbStandaloneLegs = Effect.fnUntraced(function* (unit: SyncApplyUnitInterface) {
            const accountIds: number[] = [];
            const legs = isDefined(unit.decoded.linkId)
                ? Arr.filter(unit.sources, ({ decoded }) => decoded.recordType === SyncRecordTypeEnum.TRANSACTION_LEG)
                : [];

            for (const source of legs) {
                const standalone = yield* repository.findRow('transactions', source.decoded.zone, source.decoded.recordName);

                if (isDefined(standalone)) {
                    const entryAccountIds = yield* mergeRepository.findAccountIds([standalone.localRowId]);

                    accountIds.push(...entryAccountIds);
                    yield* repository.deleteRow('transactions', standalone.localRowId);
                }
            }

            return accountIds;
        });

        const redirectMovedUnit = Effect.fn('SyncApplyUnitService.redirectMovedUnit')(function* (unit: SyncApplyUnitInterface) {
            const [source] = unit.sources;
            const { decoded } = unit;

            if (
                isNotEmptyString(unit.movedTo) ||
                isNotEmptyString(unit.movedFrom) ||
                unit.sources.length !== 1 ||
                decoded.recordType === SyncRecordTypeEnum.TRANSACTION_LEG ||
                isDefined(decoded.linkId)
            ) {
                return unit;
            }

            const parentTable = SYNC_RECORD_DEFINITIONS[decoded.recordType].parent.tableName;

            const existingParent = yield* repository.findRow(parentTable, decoded.zone, decoded.recordName);

            if (isDefined(existingParent)) {
                return unit;
            }

            const stored = yield* recordRepository.find(decoded.zone, decoded.recordName);
            const movedTo = readStoredMovedTo(stored?.payload ?? null);

            const movedParent = isNotEmptyString(movedTo) ? yield* repository.findRow(parentTable, movedTo, decoded.recordName) : null;

            if (!isNotEmptyString(movedTo) || !isDefined(movedParent)) {
                return unit;
            }

            const redirected = yield* redirectToZone(source, movedTo);

            return { ...unit, incoming: [redirected], sources: [redirected], decoded: redirected.decoded } satisfies SyncApplyUnitInterface;
        });

        const clearForeignInsertedSource = Effect.fnUntraced(function* (
            decoded: SyncApplyUnitInterface['decoded'],
            insertedId: number | undefined,
            sourceId: number | undefined
        ) {
            if (
                decoded.recordType === SyncRecordTypeEnum.TRANSACTION &&
                isDefined(insertedId) &&
                isDefined(sourceId) &&
                !(yield* repository.isAccountInZone(sourceId, decoded.zone))
            ) {
                yield* repository.updateRow(SYNC_RECORD_DEFINITIONS[decoded.recordType].parent.tableName, insertedId, {
                    yield_source_account_id: null
                });
            }
        });

        const admit = Effect.fnUntraced(function* (
            unit: SyncApplyUnitInterface,
            decoded: SyncApplyUnitInterface['decoded'],
            outbox: SyncOutboxEntityInterface | undefined,
            heldFor: (names: readonly string[]) => readonly string[]
        ) {
            const { parent } = SYNC_RECORD_DEFINITIONS[decoded.recordType];
            const [parentRow] = decoded.rows;
            const unitKeys = new Set(decoded.rows.map(row => getSyncRowKey(row.tableName, row.syncId)));
            const { missing, resolutions } = yield* childApplyService.preResolveRows(decoded.rows, unitKeys);
            const existing = yield* repository.findRow(parent.tableName, decoded.zone, decoded.recordName);
            const source =
                isDefined(existing) && isDefined(outbox) && decoded.recordType === SyncRecordTypeEnum.TRANSACTION
                    ? yield* mergeRepository.findSource(
                          existing.localRowId,
                          [existing.localRowId, resolutions.get(parentRow)?.get(mergeParentProperty)].filter(isDefined)
                      )
                    : null;
            const isMergeMissing = missing?.column === mergeParentProperty;
            const isKeepable =
                isDefined(outbox) ||
                (missing?.tableName === 'accounts' && decoded.zone === PERSONAL_SYNC_ZONE && !isDefined(decoded.linkId));
            const isDeletedHere =
                isKeepable &&
                isDefined(existing) &&
                missing?.kind === SyncReferenceKindEnum.SYNC_ID &&
                (yield* mergeRepository.isDeletedHere(missing.key, decoded));
            const isMergeLost =
                isMergeMissing &&
                isDefined(existing) &&
                (source?.isUndone === 1 || isDeletedHere || (yield* mergeRepository.isDeletionPending(missing.key)));
            const claim =
                !isDefined(existing) && !isDefined(missing) && mergeService.isGenerated(decoded)
                    ? yield* mergeService.check(decoded, resolutions, heldFor)
                    : { isRefused: false, unconfirmed: null };

            return {
                missing: isMergeLost ? null : (missing ?? claim.unconfirmed),
                outbox,
                resolutions,
                source,
                isMergeLost,
                isLocalKept: isDeletedHere && !isMergeMissing,
                isMergeNamed: isDefined(entryApplyService.findMergeName(unit.decoded.rows)),
                isRefused: claim.isRefused
            };
        });

        const updateExisting = Effect.fnUntraced(function* (
            unit: SyncApplyUnitInterface,
            localParent: SyncLocalRowInterface,
            unitIds: Map<string, number>,
            { outbox, resolutions, source, isMergeLost, isMergeNamed }: Effect.Success<ReturnType<typeof admit>>
        ) {
            const { decoded } = unit;
            const { parent: parentDescriptor, children } = SYNC_RECORD_DEFINITIONS[decoded.recordType];
            const parentTable = parentDescriptor.tableName;
            const [parentRow] = decoded.rows;
            const parentKey = getSyncRowKey(parentTable, parentRow.syncId);
            const parentLocalId = localParent.localRowId;
            const changedColumns = isDefined(outbox) ? readChangedColumns(outbox.changedColumns) : [];
            const { baseRows, baseEntries, isUploaded } = yield* entryApplyService.loadBase(unit);
            const localCells = toLocalCells(parentDescriptor, localParent);
            const baseParent = baseRows.get(parentKey);
            const baseCells = isDefined(baseParent) ? yield* childApplyService.toBaseCells(parentDescriptor, baseParent, unitIds) : null;
            const changedProperties = new Set(
                parentDescriptor.columns
                    .filter(column => changedColumns.includes(getSyncColumnName(parentDescriptor, column.property)))
                    .map(column => column.property)
            );

            unitIds.set(parentKey, parentLocalId);

            const accountIds =
                decoded.recordType === SyncRecordTypeEnum.TRANSACTION ? yield* mergeRepository.findAccountIds([parentLocalId]) : [];
            const incomingParentCells = toServerCells(parentDescriptor, parentRow, resolutions, unitIds);
            const serverParentCells = yield* keepLocalYieldCells(decoded.recordType, incomingParentCells, localCells, decoded.zone);
            const result = mergeSyncRow({
                local: localCells,
                base: baseCells,
                server: serverParentCells,
                localChanged: changedProperties,
                authorship: SYNC_AUTHORSHIP_COLUMNS[parentTable] ?? null
            });
            const normalizedCells = normalizeMergedYield(decoded.recordType, result.merged);
            const markedCells = raiseRefundMarker(decoded.recordType, localCells, normalizedCells);
            const merge =
                decoded.recordType === SyncRecordTypeEnum.TRANSACTION
                    ? yield* mergeService.resolve(parentLocalId, markedCells, {
                          base: baseCells,
                          local: localCells,
                          server: serverParentCells,
                          isLocalChanged: changedProperties.has(mergeParentProperty),
                          isMergeLost,
                          isMergeNamed,
                          source
                      })
                    : { cells: markedCells, isParentKept: false, leftMergeIds: [] };
            const updates = diffSyncCells(parentDescriptor, merge.cells, localCells);
            const kept = [
                ...Object.keys(serverParentCells).filter(property => merge.cells[property] !== (serverParentCells[property] ?? null)),
                ...[...changedProperties].filter(property => !(property in serverParentCells))
            ]
                .filter(property => property !== mergeParentProperty)
                .concat(merge.isParentKept ? [mergeParentProperty] : [])
                .map(property => getSyncColumnName(parentDescriptor, property));
            const leftMergeIds = [...merge.leftMergeIds];
            const touchedRows: Array<readonly [string, string]> = [[parentTable, parentRow.syncId]];
            let isWritten = isNotEmptyArray(Object.keys(updates));

            if (isWritten) {
                yield* repository.updateRow(parentTable, parentLocalId, updates);
                yield* SYNC_SEARCH_TITLE_TABLES.has(parentTable) ? repository.refreshSearchTitle(parentTable, parentLocalId) : Effect.void;
            }

            for (const tableName of new Set(children.map(child => child.descriptor.tableName))) {
                const context = {
                    resolutions,
                    unitIds,
                    baseRows,
                    baseEntries,
                    isUploaded,
                    isGated: isDefined(outbox) && changedColumns.includes(tableName),
                    isParentTimingUnchanged: localCells['operatedAt'] === serverParentCells['operatedAt']
                };
                const childResult =
                    tableName === entriesTable
                        ? yield* entryApplyService.sync(unit, parentLocalId, false, context)
                        : {
                              ...(yield* childApplyService.syncChildTable(unit, tableName, parentLocalId, context)),
                              leftMergeIds: [],
                              accountIds: []
                          };

                kept.push(...childResult.keptColumns);
                leftMergeIds.push(...childResult.leftMergeIds);
                accountIds.push(...childResult.accountIds);
                isWritten ||= childResult.isWritten;

                if (childResult.isWritten) {
                    touchedRows.push(
                        ...decoded.rows.filter(row => row.tableName === tableName).map(row => [tableName, row.syncId] as const)
                    );
                }
            }

            if (isDefined(outbox) && decoded.recordType === SyncRecordTypeEnum.TRANSACTION) {
                yield* mergeRepository.alignAccounts(parentLocalId);
            }

            const keptColumns = resolveKeptColumns(
                isDefined(outbox),
                kept,
                merge.cells[refundMarkerProperty] === 1 && serverParentCells[refundMarkerProperty] !== 1,
                parentDescriptor
            );

            return { isWritten, keptColumns, accountIds, touchedRows, leftMergeIds };
        });

        const keepComment = Effect.fnUntraced(function* (unit: SyncApplyUnitInterface) {
            const [{ tableName, syncZone, syncId, values }] = unit.decoded.rows;
            const local = yield* repository.findRow(tableName, syncZone, syncId);
            const { baseRows } = yield* entryApplyService.loadBase(unit);
            const [comment, baseComment] = [values, baseRows.get(getSyncRowKey(tableName, syncId))?.values].map(cells =>
                normalizeSyncCell(cells?.['comment'])
            );

            if (isDefined(local) && isDefined(comment) && comment !== baseComment && (local['comment'] ?? null) === baseComment) {
                yield* repository.updateRow(tableName, local.localRowId, { comment });
            }
        });

        const insertUnit = Effect.fnUntraced(function* (
            unit: SyncApplyUnitInterface,
            unitIds: Map<string, number>,
            { resolutions, isRefused }: Effect.Success<ReturnType<typeof admit>>
        ) {
            const { decoded } = unit;
            const [parentRow] = decoded.rows;
            const isTransaction = decoded.recordType === SyncRecordTypeEnum.TRANSACTION;

            for (const row of decoded.rows.filter(candidate => !isTransaction || candidate.tableName !== entriesTable)) {
                yield* childApplyService.insertRow(row, resolutions, unitIds);
            }

            const insertedId = unitIds.get(getSyncRowKey(SYNC_RECORD_DEFINITIONS[decoded.recordType].parent.tableName, parentRow.syncId));
            const leftMergeIds: number[] = [];

            if (isTransaction && isDefined(insertedId)) {
                const entries = yield* entryApplyService.sync(unit, insertedId, true, {
                    resolutions,
                    unitIds,
                    baseRows: new Map(),
                    baseEntries: null,
                    isUploaded: false,
                    isGated: false,
                    isParentTimingUnchanged: false
                });

                leftMergeIds.push(...entries.leftMergeIds, ...(isRefused ? [insertedId] : []));
            }

            yield* clearForeignInsertedSource(decoded, insertedId, resolutions.get(parentRow)?.get(yieldSourceProperty));

            return {
                isWritten: true,
                keptColumns: null,
                accountIds: [],
                touchedRows: decoded.rows.map(row => [row.tableName, row.syncId] as const),
                leftMergeIds
            };
        });

        const applyUnit = Effect.fn('SyncApplyUnitService.applyUnit')(function* (
            unit: SyncApplyUnitInterface,
            heldFor: (names: readonly string[]) => readonly string[],
            findWaitingMerge: (name: string) => Effect.Effect<readonly SyncRowInterface[] | null, DbError, Db>
        ) {
            const decoded = yield* entryApplyService.adopt(normalizeIncomingYield(unit.decoded), findWaitingMerge);
            const parentTable = SYNC_RECORD_DEFINITIONS[decoded.recordType].parent.tableName;
            const [parentRow] = decoded.rows;
            const done: SyncUnitOutcomeInterface = {
                missing: null,
                isLocalKept: false,
                isWritten: false,
                touchedRows: [],
                accountIds: [],
                keptColumns: null,
                leftMergeIds: [],
                localId: null
            };

            if (isNotEmptyString(unit.movedTo)) {
                const target = yield* repository.findRow(parentTable, unit.movedTo, decoded.recordName);
                const missing = { column: '', tableName: parentTable, kind: SyncReferenceKindEnum.SYNC_ID, key: decoded.recordName };

                return isDefined(target) ? done : { ...done, missing };
            }

            const outbox = yield* repository.findOutbox(decoded.zone, decoded.recordName);

            if (outbox?.operation === SyncOutboxOperationEnum.DELETE) {
                return { ...done, ...(yield* entryApplyService.returnCopies(decoded)) };
            }

            const admission = yield* admit(unit, decoded, outbox, heldFor);

            if (admission.isLocalKept) {
                yield* keepComment(unit);

                return { ...done, isLocalKept: true };
            }

            if (isDefined(admission.missing)) {
                return { ...done, missing: admission.missing };
            }

            yield* rezoneMovedRow(unit);

            const localParent = yield* repository.findRow(parentTable, decoded.zone, decoded.recordName);
            const unitIds = new Map<string, number>();
            const absorbedAccountIds = yield* absorbStandaloneLegs(unit);
            const applied = { ...unit, decoded };
            const written = isDefined(localParent)
                ? yield* updateExisting(applied, localParent, unitIds, admission)
                : yield* insertUnit(applied, unitIds, admission);
            const localParentId = unitIds.get(getSyncRowKey(parentTable, parentRow.syncId));
            const isTransaction = decoded.recordType === SyncRecordTypeEnum.TRANSACTION;

            return {
                ...done,
                ...written,
                localId: isTransaction ? (localParentId ?? null) : null,
                accountIds: [
                    ...absorbedAccountIds,
                    ...written.accountIds,
                    ...(isDefined(localParentId) && isTransaction ? yield* mergeRepository.findAccountIds([localParentId]) : []),
                    ...(decoded.recordType === SyncRecordTypeEnum.ACCOUNT ? [localParentId] : []),
                    ...(decoded.recordType === SyncRecordTypeEnum.DEBT_EVENT
                        ? [admission.resolutions.get(parentRow)?.get('debtAccountId')]
                        : [])
                ].filter(isDefined)
            } satisfies SyncUnitOutcomeInterface;
        });

        return { applyUnit, redirectMovedUnit };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyUnitService, SyncApplyUnitService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncMergeRepository.layer,
            SyncChildApplyService.layer,
            SyncEntryApplyService.layer,
            SyncRecordRepository.layer,
            SyncMergeService.layer
        ])
    );
}
