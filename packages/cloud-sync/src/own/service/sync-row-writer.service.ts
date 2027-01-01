import { PERSONAL_SYNC_ZONE, SyncApplyStateRepository, SyncRecordTypeEnum } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isString } from '@rnw-community/shared';

import { SYNC_INSERT_PLACEHOLDERS } from '../../apply/constant/sync-insert-placeholders.constant';
import { SYNC_SEARCH_TITLE_TABLES, SYNC_TABLE_DESCRIPTORS } from '../../apply/constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../../apply/repository/sync-apply.repository';
import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SyncAccountBalanceRefresher } from '../../apply/service/sync-account-balance-refresher.service';
import { getSyncColumnName } from '../../apply/utils/get-sync-column-name.util';
import { getSyncRowKey } from '../../apply/utils/get-sync-row-key.util';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { toServerCells } from '../../apply/utils/to-server-cells.util';
import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { decodeSyncRecord } from '../../mapping/utils/decode-sync-record.util';
import { SYNC_CLAIM_NAMES } from '../constant/sync-claim-names.constant';
import { SYNC_UNIT_SCHEMA } from '../constant/sync-doc-schema.constant';
import { SYNC_RECORD_ORDER } from '../constant/sync-record-order.constant';
import { SYNC_REQUIRED_TABLES } from '../constant/sync-required-tables.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { SyncRowRepository } from '../repository/sync-row.repository';
import { isLaterSyncStamp } from '../utils/is-later-sync-stamp.util';
import { listSyncClaims } from '../utils/list-sync-claims.util';
import { omitSyncFields } from '../utils/omit-sync-fields.util';
import { readSyncLines } from '../utils/read-sync-lines.util';

import type { SyncCellType } from '../../apply/type/sync-cell.type';
import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncWireValueType } from '../../mapping/type/sync-wire-value.type';
import type { SyncRowRecordInterface } from '../interface/sync-row-record.interface';
import type { SyncOwnStoreType } from '../type/sync-own-store.type';
import type { Db, DbError } from '@budgie/contracts';

export class SyncRowWriter extends Context.Service<SyncRowWriter>()('@budgie/cloud-sync/SyncRowWriter', {
    make: Effect.gen(function* () {
        const rowRepository = yield* SyncRowRepository;
        const docRepository = yield* SyncDocRepository;
        const applyRepository = yield* SyncApplyRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const stateRepository = yield* SyncApplyStateRepository;
        const balanceRefresher = yield* SyncAccountBalanceRefresher;
        const labelTables = new Set(['categories', 'tags']);
        const ruleTables = new Set([...labelTables, 'rules']);
        const decodeFields = Schema.decodeUnknownOption(Schema.fromJsonString(SYNC_UNIT_SCHEMA));
        const unreadableHold = { tableName: 'unreadable', key: '' };

        const findIds = Effect.fnUntraced(function* (syncZone: string, references: readonly SyncRowReferenceInterface[]) {
            const ids = new Map<string, number>();

            for (const [tableName, wanted] of Object.entries(Arr.groupBy(references, reference => reference.tableName))) {
                const keys = [...new Set(wanted.map(({ key }) => key))];

                if (tableName === 'instruments') {
                    for (const key of keys) {
                        const definition = wanted.find(reference => reference.key === key)?.instrumentDefinition;
                        const localId = yield* applyRepository.resolveInstrument(key, definition);

                        if (isDefined(localId)) {
                            ids.set(getSyncRowKey(tableName, key), localId);
                        }
                    }
                } else if (isDefined(SYNC_NATURAL_KEY_PROPERTIES[tableName])) {
                    const rows = yield* applyRepository.findNaturalKeyIds(tableName, SYNC_NATURAL_KEY_PROPERTIES[tableName], keys);

                    rows.forEach(({ key, localId }) => ids.set(getSyncRowKey(tableName, key), localId));
                } else {
                    const zones = labelTables.has(tableName) ? [syncZone, PERSONAL_SYNC_ZONE] : [syncZone];
                    const rows = yield* applyRepository.findLocalIdsBySyncIds(tableName, keys);

                    for (const zone of zones) {
                        rows.filter(row => row.syncZone === zone).forEach(({ syncId, localId }) =>
                            ids.set(getSyncRowKey(tableName, syncId), localId)
                        );
                    }
                }
            }

            return ids;
        });

        const upsertRows = Effect.fnUntraced(function* (
            tableName: string,
            rows: readonly SyncRowInterface[],
            ids: ReadonlyMap<string, number>,
            extraCells: (row: SyncRowInterface) => Readonly<Record<string, SyncCellType>>
        ) {
            const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
            const localIds = new Map<string, number>();
            const cells = rows.map(row => ({
                sync_zone: row.syncZone,
                sync_id: row.syncId,
                ...Object.fromEntries(
                    Object.entries(toServerCells(descriptor, row, new Map(), ids)).map(([property, cell]) => [
                        getSyncColumnName(descriptor, property),
                        cell
                    ])
                ),
                ...SYNC_INSERT_PLACEHOLDERS[tableName]?.(row.syncId),
                ...extraCells(row)
            }));

            for (const group of Object.values(Arr.groupBy(cells, row => Object.keys(row).join(',')))) {
                const saved = yield* rowRepository.upsert(tableName, Object.keys(group[0]), group.map(Object.values));

                saved.forEach(({ syncId, localId }) => localIds.set(syncId, localId));
            }

            return localIds;
        });

        const hold = Effect.fnUntraced(function* (
            syncZone: string,
            record: SyncRowRecordInterface,
            missing: ReadonlyArray<Pick<SyncRowReferenceInterface, 'key' | 'tableName'>>
        ) {
            yield* pendingRepository.addPending({
                syncZone,
                syncId: record.syncId,
                recordType: record.recordType,
                missingRecordType: missing[0].tableName,
                missingSyncId: [...new Set(missing.map(({ key }) => key))].join(','),
                payload: yield* stringifySyncJson(record.fields)
            });
        });

        const findAffectedAccounts = Effect.fnUntraced(function* (
            recordType: SyncAggregateRecordType,
            writtenIds: readonly number[],
            rows: readonly SyncRowInterface[],
            ids: ReadonlyMap<string, number>
        ) {
            if (recordType === SyncRecordTypeEnum.TRANSACTION) {
                return yield* rowRepository.findAccountIds(writtenIds);
            }

            if (recordType === SyncRecordTypeEnum.DEBT_EVENT) {
                return rows
                    .flatMap(({ references }) => references.filter(({ column }) => column === 'debtAccountId'))
                    .map(({ tableName, key }) => ids.get(getSyncRowKey(tableName, key)))
                    .filter(isDefined);
            }

            return recordType === SyncRecordTypeEnum.ACCOUNT ? writtenIds : [];
        });

        const writeRecords = Effect.fnUntraced(function* (
            syncZone: string,
            recordType: SyncAggregateRecordType,
            records: readonly SyncRowRecordInterface[]
        ) {
            const { parent, children } = SYNC_RECORD_DEFINITIONS[recordType];
            const isOutside = ({ tableName }: SyncRowReferenceInterface) => tableName !== parent.tableName;
            const decoded = yield* Effect.forEach(records, record =>
                decodeSyncRecord({
                    recordType,
                    recordName: record.syncId,
                    zone: syncZone,
                    schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
                    encryptedFields: record.fields
                }).pipe(
                    Effect.map(({ rows }) => ({ record, rows })),
                    Effect.orElseSucceed(() => ({ record, rows: [] }))
                )
            );
            const outside = decoded.flatMap(({ rows }) => rows.flatMap(({ references }) => references.filter(isOutside)));
            const ids = yield* findIds(syncZone, outside);
            const isMissing = ({ tableName, key }: SyncRowReferenceInterface) =>
                tableName !== 'transaction_entries' && !ids.has(getSyncRowKey(tableName, key));
            const writable: typeof decoded = [];
            const unresolved = new Map<string, readonly SyncRowReferenceInterface[]>();

            yield* pendingRepository.removePendingBatch(records.map(({ syncId }) => ({ syncZone, syncId })));

            for (const item of decoded) {
                const missing = item.rows.flatMap(({ references }) => references.filter(isOutside)).filter(isMissing);
                const required = missing.find(({ tableName }) => SYNC_REQUIRED_TABLES.includes(tableName));

                if (isEmptyArray(item.rows)) {
                    yield* hold(syncZone, item.record, [unreadableHold]);
                } else if (isDefined(required)) {
                    yield* hold(syncZone, item.record, [required, ...missing]);
                } else {
                    unresolved.set(item.record.syncId, missing);
                    writable.push(item);
                }
            }

            const parentRows = writable.map(({ rows }) => rows[0]);
            const localIds = yield* upsertRows(parent.tableName, parentRows, ids, () => ({}));
            const localIdOf = (syncId: string) => localIds.get(syncId) ?? 0;
            const inside = parentRows.flatMap(row =>
                row.references.filter(({ tableName }) => tableName === parent.tableName).map(reference => ({ row, reference }))
            );
            const insideIds = yield* findIds(
                syncZone,
                inside.map(({ reference }) => reference)
            );
            const mergeIds = new Map<string, number>();

            for (const [column, references] of Object.entries(Arr.groupBy(inside, ({ reference }) => reference.column))) {
                const targets = references.map(({ row, reference }) => ({
                    row,
                    reference,
                    localId: insideIds.get(getSyncRowKey(parent.tableName, reference.key)) ?? null
                }));

                yield* rowRepository.setReferences(
                    parent.tableName,
                    getSyncColumnName(parent, column),
                    targets.map(({ row, localId }) => [localIdOf(row.syncId), localId])
                );

                for (const { row, reference, localId } of targets) {
                    if (isDefined(localId)) {
                        mergeIds.set(row.syncId, localId);
                    } else {
                        unresolved.set(row.syncId, [...(unresolved.get(row.syncId) ?? []), reference]);
                    }
                }
            }

            for (const { record } of writable) {
                const missing = unresolved.get(record.syncId) ?? [];

                yield* isNotEmptyArray(missing) ? hold(syncZone, record, missing) : Effect.void;
            }

            const writtenIds = [...localIds.values()];
            const accountsBefore = yield* findAffectedAccounts(recordType, writtenIds, parentRows, ids);

            for (const { descriptor } of children) {
                const property = descriptor.parentLink?.property ?? '';
                const parentColumn = getSyncColumnName(descriptor, property);
                const ownerOf = (row: SyncRowInterface) => row.references.find(({ column }) => column === property)?.key ?? '';
                const rows = writable
                    .flatMap(item => item.rows.filter(({ tableName }) => tableName === descriptor.tableName))
                    .filter(
                        ({ references }) =>
                            descriptor.tableName === 'transaction_entries' ||
                            !references.some(reference => isOutside(reference) && isMissing(reference))
                    );

                yield* rowRepository.deleteAbsentChildren(
                    descriptor.tableName,
                    parentColumn,
                    writtenIds,
                    descriptor.tableName === 'transaction_entries' ? rows.map(({ syncId }) => syncId) : []
                );
                yield* upsertRows(descriptor.tableName, rows, ids, row => {
                    const owner = ownerOf(row);
                    const mergeId = descriptor.tableName === 'transaction_entries' ? mergeIds.get(owner) : null;

                    return {
                        [parentColumn]: mergeId ?? localIdOf(owner),
                        ...(isDefined(mergeId) && { original_transaction_id: localIdOf(owner) })
                    };
                });
            }

            if (SYNC_SEARCH_TITLE_TABLES.has(parent.tableName)) {
                yield* rowRepository.refreshSearch(parent.tableName, writtenIds);
            }

            if (recordType === SyncRecordTypeEnum.ACCOUNT) {
                yield* rowRepository.clearArchivedDefault;
            }

            if (ruleTables.has(parent.tableName)) {
                yield* rowRepository.removeActionsOfGoneLabels;
            }

            if (recordType !== SyncRecordTypeEnum.TRANSACTION) {
                return accountsBefore;
            }

            return [...accountsBefore, ...(yield* rowRepository.findAccountIds(writtenIds))];
        });

        const keepOwnClaims = Effect.fn('SyncRowWriter.keepOwnClaims')(function* (
            records: readonly SyncRowRecordInterface[],
            stores?: readonly SyncOwnStoreType[]
        ) {
            const claims = yield* docRepository.findClaims(
                records.flatMap(({ fields }) => listSyncClaims(fields)),
                stores
            );
            const owners = new Map<string, (typeof claims)[number]>();

            for (const each of claims) {
                const known = owners.get(each.claim);

                if (!isDefined(known) || isLaterSyncStamp(each.stamp, known.stamp)) {
                    owners.set(each.claim, each);
                }
            }

            const isOwner = (syncId: string, claim: SyncWireValueType) => owners.get(`${claim}`)?.syncId === syncId;
            const { docs } = yield* docRepository.findGroup(
                records.map(({ fields }) => fields['transactionSyncId']).filter(isString),
                stores
            );
            const isRemoved = (syncId: unknown) => isString(syncId) && docs.get(syncId)?.[SYNC_UNIT.GONE]?.[0]['isRemoved'] === true;

            return records.map(({ fields, ...record }) => ({
                ...record,
                fields: {
                    ...omitSyncFields(
                        fields,
                        isRemoved(fields['transactionSyncId']) ? ['transactionSyncId', 'transactionEntrySyncId'] : []
                    ),
                    ...(isDefined(fields['transactionSyncId']) &&
                        (isRemoved(fields['transactionSyncId']) || !isOwner(record.syncId, fields['transactionSyncId'])) && {
                            deletedAt: fields['operatedAt']
                        }),
                    ...Object.fromEntries(
                        Object.entries(SYNC_CLAIM_NAMES)
                            .filter(([unit]) => isDefined(fields[unit]))
                            .map(([unit, name]) => [
                                unit,
                                JSON.stringify(readSyncLines(fields[unit]).filter(line => isOwner(record.syncId, line[name])))
                            ])
                    )
                }
            }));
        });

        const holdUnreadable = Effect.fnUntraced(function* (syncZone: string, records: readonly SyncRowRecordInterface[]) {
            const known = yield* pendingRepository.findPendingByKeys(records.map(({ syncId }) => ({ syncZone, syncId })));

            for (const record of records) {
                const row = known.find(({ syncId }) => syncId === record.syncId);

                yield* hold(syncZone, record, [
                    isDefined(row) ? { tableName: row.missingRecordType, key: row.missingSyncId } : unreadableHold
                ]);
            }
        });

        const write: (
            syncZone: string,
            records: readonly SyncRowRecordInterface[],
            unreadable?: ReadonlySet<string>
        ) => Effect.Effect<void, DbError, Db> = Effect.fn('SyncRowWriter.write')(function* (syncZone, records, unreadable = new Set()) {
            const accountIds: number[] = [];
            const readable = records.filter(({ syncId }) => !unreadable.has(syncId));
            const writable = syncZone === PERSONAL_SYNC_ZONE ? yield* keepOwnClaims(readable) : readable;

            yield* holdUnreadable(
                syncZone,
                records.filter(({ syncId }) => unreadable.has(syncId))
            );

            const deletedFirst = Order.mapInput(Order.Boolean, ({ fields }: SyncRowRecordInterface) => !isDefined(fields['deletedAt']));
            const byRecordType = Arr.groupBy(Arr.sort(writable, deletedFirst), record => record.recordType);

            yield* stateRepository.withoutTriggers(
                Effect.gen(function* () {
                    for (const recordType of SYNC_RECORD_ORDER) {
                        const batch = byRecordType[recordType] ?? [];

                        if (isNotEmptyArray(batch)) {
                            accountIds.push(...(yield* writeRecords(syncZone, recordType, batch)));
                        }
                    }
                })
            );
            yield* balanceRefresher.refresh([...new Set(accountIds)]);

            const written = new Set(records.map(({ syncId }) => syncId));
            const waiting = (yield* pendingRepository.findPendingNaming([...written])).filter(
                row => row.syncZone === syncZone && !written.has(row.syncId)
            );

            if (isNotEmptyArray(waiting)) {
                yield* write(
                    syncZone,
                    waiting.map(({ syncId, recordType, payload }) => ({
                        syncId,
                        recordType,
                        fields: Option.getOrElse(decodeFields(payload), () => ({}))
                    })),
                    unreadable
                );
            }
        });

        return {
            keepOwnClaims,
            write,
            remove: Effect.fn('SyncRowWriter.remove')(function* (syncZone: string, syncIds: readonly string[]) {
                if (isEmptyArray(syncIds)) {
                    return;
                }

                const findLocalIds = (tableName: string) =>
                    Effect.map(applyRepository.findLocalIdsBySyncIds(tableName, syncIds), rows =>
                        rows.filter(row => row.syncZone === syncZone).map(({ localId }) => localId)
                    );
                const affectedIds = yield* stateRepository.withoutTriggers(
                    Effect.gen(function* () {
                        const accountIds = yield* findLocalIds('accounts');
                        const transactionIds = [
                            ...(yield* findLocalIds('transactions')),
                            ...(yield* rowRepository.findTransactionIdsOf(accountIds))
                        ];
                        const debtEventIds = yield* findLocalIds('debt_events');
                        const touchedIds = [
                            ...(yield* rowRepository.findAccountIds(transactionIds)),
                            ...(yield* rowRepository.findDebtAccountIds(debtEventIds))
                        ];

                        yield* pendingRepository.removePendingBatch(syncIds.map(syncId => ({ syncZone, syncId })));
                        yield* rowRepository.removeTransactions(transactionIds);
                        yield* rowRepository.removeAccounts(accountIds);

                        for (const recordType of Arr.reverse(SYNC_RECORD_ORDER)) {
                            const { tableName } = SYNC_RECORD_DEFINITIONS[recordType].parent;
                            const localIds = yield* findLocalIds(tableName);

                            yield* rowRepository.removeRows(tableName, localIds);
                        }

                        return touchedIds.filter(accountId => !accountIds.includes(accountId));
                    })
                );

                yield* balanceRefresher.refresh(affectedIds);
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncRowWriter, SyncRowWriter.make).pipe(
        Layer.provide([
            SyncRowRepository.layer,
            SyncDocRepository.layer,
            SyncApplyRepository.layer,
            SyncPendingRepository.layer,
            SyncApplyStateRepository.layer
        ])
    );
}
