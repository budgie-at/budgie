import {
    Db,
    PERSONAL_SYNC_ZONE,
    SYNC_SHARING_ID,
    SyncOutboxEntityTable,
    SyncRecordEntityTable,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    SyncDocStoreEnum
} from '@budgie/contracts';
import { and, eq, ne, not, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_COPY_SCHEMA, SYNC_DOC_SCHEMA } from '../constant/sync-doc-schema.constant';
import { SYNC_RECORD_ORDER } from '../constant/sync-record-order.constant';
import { getMergeParent } from '../utils/get-merge-parent.util';
import { listMergeSources } from '../utils/list-merge-sources.util';
import { listSyncClaims } from '../utils/list-sync-claims.util';

import type { SyncMergeLinkRowInterface } from '../interface/sync-merge-link-row.interface';
import type { SyncStoredCopyInterface } from '../interface/sync-stored-copy.interface';
import type { SyncStoredDocInterface } from '../interface/sync-stored-doc.interface';
import type { SyncDocType } from '../type/sync-doc.type';
import type { SQL } from 'drizzle-orm';

export class SyncDocRepository extends Context.Service<SyncDocRepository>()('@budgie/cloud-sync/SyncDocRepository', {
    make: Effect.gen(function* () {
        const recordRepository = yield* SyncRecordRepository;
        const docJson = Schema.fromJsonString(SYNC_DOC_SCHEMA);
        const copyJson = Schema.fromJsonString(SYNC_COPY_SCHEMA);
        const ownStores = [SyncDocStoreEnum.OWN, SyncDocStoreEnum.WAITING];

        const toNestedJson = (text: string) => JSON.stringify(JSON.stringify(text)).slice(3, -3);

        const isListed = (syncIds: readonly string[]) =>
            sql`${SyncRecordEntityTable.syncId} IN (SELECT value FROM json_each(${JSON.stringify(syncIds)}))`;

        const isLabel = sql`${SyncRecordEntityTable.recordType} IN (${SyncRecordTypeEnum.CATEGORY}, ${SyncRecordTypeEnum.TAG})`;
        const sharedIds = sql`(SELECT key FROM sync_record sharing, json_each(sharing.payload)
            WHERE sharing.sync_zone = ${SyncDocStoreEnum.OWN} AND sharing.sync_id = ${SYNC_SHARING_ID} AND json_extract(value, '$[0].member') IS NOT NULL)`;
        const isNamedForFamily = sql`EXISTS (SELECT 1 FROM sync_record own WHERE own.sync_zone = ${SyncDocStoreEnum.OWN}
            AND instr(own.payload, ${SyncRecordEntityTable.syncId}) > 0 AND CASE own.record_type
                WHEN ${SyncRecordTypeEnum.BUDGET} THEN own.sync_id IN ${sharedIds}
                WHEN ${SyncRecordTypeEnum.TRANSACTION} THEN NOT EXISTS (SELECT 1 FROM json_each(own.payload, '$.CORE[0].entries') entries, json_each(entries.value)
                    line WHERE json_extract(line.value, '$.accountSyncId') NOT IN ${sharedIds}) END)`;

        const findRows = (store: SyncDocStoreEnum, condition?: SQL, limit = Number.MAX_SAFE_INTEGER) =>
            Db.query(db =>
                db
                    .select({
                        syncId: SyncRecordEntityTable.syncId,
                        recordType: SyncRecordEntityTable.recordType,
                        payload: SyncRecordEntityTable.payload,
                        tag: SyncRecordEntityTable.systemFields
                    })
                    .from(SyncRecordEntityTable)
                    .where(and(eq(SyncRecordEntityTable.syncZone, store), condition))
                    .orderBy(SyncRecordEntityTable.syncId)
                    .limit(limit)
            );

        const readDocs = (rows: Effect.Success<ReturnType<typeof findRows>>) =>
            Effect.forEach(
                rows,
                Effect.fnUntraced(function* ({ payload, ...row }) {
                    return { ...row, doc: yield* Schema.decodeEffect(docJson)(payload ?? '{}') } satisfies SyncStoredDocInterface;
                })
            ).pipe(Effect.orDie);

        const readCopies = (rows: Effect.Success<ReturnType<typeof findRows>>) =>
            Effect.forEach(
                rows,
                Effect.fnUntraced(function* ({ payload, syncId, ...row }) {
                    return {
                        ...row,
                        name: syncId,
                        copy: yield* Schema.decodeEffect(copyJson)(payload ?? '')
                    } satisfies SyncStoredCopyInterface;
                })
            ).pipe(Effect.orDie);

        const findDocs = (store: SyncDocStoreEnum, syncIds: readonly string[]) =>
            isEmptyArray(syncIds) ? Effect.succeed([]) : Effect.flatMap(findRows(store, isListed(syncIds)), readDocs);

        const findPointerRows = (stores: readonly SyncDocStoreEnum[]) =>
            Db.unsafeRead<{ readonly syncId: string; readonly parent: string }>(
                `SELECT sync_id AS syncId, json_extract(payload, '$.INTO[0].consolidationParentTransactionSyncId') AS parent FROM sync_record
                WHERE sync_zone IN (SELECT value FROM json_each(?)) AND payload LIKE '%"consolidationParentTransactionSyncId":%'`,
                [JSON.stringify(stores)]
            );

        const findPointers = Effect.fnUntraced(function* (stores: readonly SyncDocStoreEnum[]) {
            const pointers = new Map<string, readonly string[]>();
            const rows = yield* findPointerRows(stores);

            for (const { syncId, parent } of rows) {
                pointers.set(parent, [...(pointers.get(parent) ?? []), syncId]);
            }

            return pointers;
        });

        const change = (tableName: string, statement: string, ...parameters: readonly string[]) =>
            Db.mutation(
                { type: 'update', tables: [tableName] },
                Db.query(db => db.$client.unsafe(statement, [...parameters])).pipe(Effect.asVoid)
            );

        const selectUnknown = SYNC_RECORD_ORDER.map(
            recordType => `SELECT '${recordType}' AS recordType, sync_id AS syncId FROM ${SYNC_RECORD_DEFINITIONS[recordType].parent.tableName}
                WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND sync_id NOT IN (SELECT sync_id FROM sync_record WHERE sync_zone = '${SyncDocStoreEnum.OWN}')`
        ).join(' UNION ALL ');

        const findMarks = (isLabel: boolean, limit: number) =>
            Effect.map(
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT mark.sync_id AS syncId FROM sync_outbox mark
                    LEFT JOIN sync_record own ON own.sync_zone = ?2 AND own.sync_id = mark.sync_id
                    WHERE mark.sync_zone = ?1 AND COALESCE(own.record_type IN (?3, ?4), 0) = ?5 ORDER BY mark.sync_id LIMIT ?6`,
                    [
                        SyncDocStoreEnum.FAMILY,
                        SyncDocStoreEnum.OWN,
                        SyncRecordTypeEnum.CATEGORY,
                        SyncRecordTypeEnum.TAG,
                        Number(isLabel),
                        limit
                    ]
                ),
                rows => rows.map(({ syncId }) => syncId)
            );

        return {
            findDocs,
            findUnknownIds: Effect.map(
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT syncId FROM (${selectUnknown}) WHERE syncId NOT IN (SELECT sync_id FROM categories WHERE is_default OR is_system_category)`
                ),
                rows => rows.map(({ syncId }) => syncId)
            ),
            markUnknown: change(
                'sync_outbox',
                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT recordType, '${PERSONAL_SYNC_ZONE}', syncId
                FROM (${selectUnknown}) WHERE true ON CONFLICT (sync_zone, sync_id) DO NOTHING`
            ),
            findGroup: Effect.fn('SyncDocRepository.findGroup')(function* (
                syncIds: readonly string[],
                stores: readonly SyncDocStoreEnum[] = ownStores
            ) {
                const docs = new Map<string, SyncDocType>();
                const recordTypes = new Map<string, string>();
                const seen = new Set(syncIds);
                const pointers = isEmptyArray(syncIds) ? new Map<string, readonly string[]>() : yield* findPointers(stores);
                let wanted = [...seen];

                while (isNotEmptyArray(wanted)) {
                    const known = wanted;

                    for (const { syncId, recordType, doc } of (yield* Effect.forEach(stores, store => findDocs(store, known))).flat()) {
                        docs.set(syncId, { ...docs.get(syncId), ...doc });
                        recordTypes.set(syncId, recordType);
                    }

                    wanted = known
                        .flatMap(syncId => [
                            getMergeParent(docs.get(syncId)),
                            ...listMergeSources(docs.get(syncId)),
                            ...(pointers.get(syncId) ?? [])
                        ])
                        .filter(isDefined)
                        .filter(syncId => !seen.has(syncId));
                    wanted.forEach(syncId => seen.add(syncId));
                }

                return { docs, recordTypes };
            }),
            findClaims: Effect.fn('SyncDocRepository.findClaims')(function* (
                claims: readonly string[],
                stores: readonly SyncDocStoreEnum[] = ownStores
            ) {
                if (isEmptyArray(claims)) {
                    return [];
                }

                const named = yield* Effect.forEach(stores, store =>
                    findRows(
                        store,
                        sql`(payload LIKE '%fingerprint%' OR payload LIKE '%"externalIds"%' OR payload LIKE '%"transactionSyncId"%')
                        AND EXISTS (SELECT 1 FROM json_each(${JSON.stringify(claims.map(toNestedJson))}) WHERE instr(payload, value) > 0)`
                    )
                );
                const syncIds = [...new Set(named.flat().map(({ syncId }) => syncId))];
                const docs = new Map<string, SyncDocType>();

                for (const { syncId, doc } of (yield* Effect.forEach(stores, store => findDocs(store, syncIds))).flat()) {
                    docs.set(syncId, { ...docs.get(syncId), ...doc });
                }

                return [...docs].flatMap(([syncId, doc]) =>
                    Object.values(doc)
                        .filter(isDefined)
                        .flatMap(([value, stamp]) => listSyncClaims(value).map(claim => ({ syncId, claim, stamp })))
                );
            }),
            findWaiting: Effect.fn('SyncDocRepository.findWaiting')(function* (limit: number) {
                const steps = [
                    and(isLabel, not(isNamedForFamily)),
                    and(not(isLabel), ne(SyncRecordEntityTable.syncId, SYNC_SHARING_ID)),
                    isLabel,
                    eq(SyncRecordEntityTable.syncId, SYNC_SHARING_ID)
                ];

                for (const condition of steps) {
                    const rows = yield* findRows(SyncDocStoreEnum.WAITING, condition, limit);

                    if (isNotEmptyArray(rows)) {
                        return yield* readDocs(rows);
                    }
                }

                return [];
            }),
            findCopies: (names: readonly string[]) => Effect.flatMap(findRows(SyncDocStoreEnum.FAMILY, isListed(names)), readCopies),
            findCopiesOf: (person: string) =>
                Effect.flatMap(
                    findRows(
                        SyncDocStoreEnum.FAMILY,
                        sql`${SyncRecordEntityTable.syncId} >= ${`${person}/`} AND ${SyncRecordEntityTable.syncId} < ${`${person}0`}`
                    ),
                    readCopies
                ),
            findNamedIds: (person: string, member: string, syncIds: readonly string[]) =>
                Effect.map(
                    Db.unsafeRead<{ readonly syncId: string }>(
                        `SELECT value AS syncId FROM json_each(?1) WHERE EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?2
                            AND sync_id >= ?3 || '/' AND sync_id < ?3 || '0' AND instr(payload, value) > 0
                            AND json_extract(payload, '$.member') = ?4)`,
                        [JSON.stringify(syncIds), SyncDocStoreEnum.FAMILY, person, member]
                    ),
                    rows => new Set(rows.map(({ syncId }) => syncId))
                ),
            findCopyNames: Effect.map(findRows(SyncDocStoreEnum.FAMILY), rows => rows.map(({ syncId }) => syncId)),
            saveDocs: (store: SyncDocStoreEnum, rows: readonly SyncStoredDocInterface[]) =>
                recordRepository.bulkUpsert(
                    rows.map(({ syncId, recordType, doc, tag }) => ({
                        syncZone: store,
                        syncId,
                        recordType,
                        systemFields: tag,
                        payload: JSON.stringify(doc)
                    }))
                ),
            saveCopies: (rows: readonly SyncStoredCopyInterface[]) =>
                recordRepository.bulkUpsert(
                    rows.map(({ name, recordType, copy, tag }) => ({
                        syncZone: SyncDocStoreEnum.FAMILY,
                        syncId: name,
                        recordType,
                        systemFields: tag,
                        payload: JSON.stringify(copy)
                    }))
                ),
            remove: (store: SyncDocStoreEnum, syncIds: readonly string[]) =>
                change(
                    'sync_record',
                    'DELETE FROM sync_record WHERE sync_zone = ? AND sync_id IN (SELECT value FROM json_each(?))',
                    store,
                    JSON.stringify(syncIds)
                ),
            findChanged: (recordType: SyncRecordTypeEnum, afterId: number, limit: number) =>
                Db.query(db =>
                    db.query.SyncOutboxEntityTable.findMany({
                        where: { syncZone: PERSONAL_SYNC_ZONE, recordType, id: { gt: afterId } },
                        orderBy: { id: 'asc' },
                        limit
                    })
                ),
            findChanges: (syncIds: readonly string[]) =>
                Db.query(db =>
                    db
                        .select()
                        .from(SyncOutboxEntityTable)
                        .where(
                            and(
                                eq(SyncOutboxEntityTable.syncZone, PERSONAL_SYNC_ZONE),
                                sql`${SyncOutboxEntityTable.syncId} IN (SELECT value FROM json_each(${JSON.stringify(syncIds)}))`
                            )
                        )
                ),
            findLinks: (syncIds: readonly string[]) =>
                Db.unsafeRead<SyncMergeLinkRowInterface>(
                    `WITH RECURSIVE linked(id) AS (
                        SELECT id FROM transactions WHERE sync_zone = ?1 AND sync_id IN (SELECT value FROM json_each(?2))
                        UNION SELECT source.id FROM linked INNER JOIN transactions source ON source.consolidation_parent_transaction_id = linked.id
                        UNION SELECT source.consolidation_parent_transaction_id FROM linked INNER JOIN transactions source ON source.id = linked.id
                            AND source.consolidation_parent_transaction_id IS NOT NULL
                    )
                    SELECT source.sync_id AS source, parent.sync_id AS parent, parent.id AS parentId, parent.consolidation_type AS consolidationType,
                        parent.external_id AS externalId, parent.external_source AS externalSource
                    FROM linked INNER JOIN transactions source ON source.id = linked.id
                    INNER JOIN transactions parent ON parent.id = source.consolidation_parent_transaction_id
                    ORDER BY source.sync_id`,
                    [PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)]
                ),
            findDebtEventIds: (transactionSyncIds: readonly string[]) =>
                Effect.map(
                    Db.unsafeRead<{ readonly syncId: string }>(
                        `SELECT sync_id AS syncId FROM sync_record WHERE sync_zone IN (SELECT value FROM json_each(?1)) AND record_type = ?2
                        AND json_extract(payload, '$.CORE[0].transactionSyncId') IN (SELECT value FROM json_each(?3))`,
                        [JSON.stringify(ownStores), SyncRecordTypeEnum.DEBT_EVENT, JSON.stringify(transactionSyncIds)]
                    ),
                    rows => rows.map(({ syncId }) => syncId)
                ),
            findMissingIds: (syncIds: readonly string[]) =>
                Effect.map(
                    Db.unsafeRead<{ readonly syncId: string }>(
                        `SELECT value AS syncId FROM json_each(?2) WHERE ${SYNC_RECORD_ORDER.map(
                            recordType =>
                                `NOT EXISTS (SELECT 1 FROM ${SYNC_RECORD_DEFINITIONS[recordType].parent.tableName} WHERE sync_zone = ?1 AND sync_id = value)`
                        ).join(' AND ')}`,
                        [PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)]
                    ),
                    rows => new Set(rows.map(({ syncId }) => syncId))
                ),
            forgetChanges: (syncZone: string, syncIds: readonly string[]) =>
                change(
                    'sync_outbox',
                    'DELETE FROM sync_outbox WHERE sync_zone = ? AND sync_id IN (SELECT value FROM json_each(?))',
                    syncZone,
                    JSON.stringify(syncIds)
                ),
            markCopies: (syncIds: readonly string[]) =>
                change(
                    'sync_outbox',
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT 'Copy', ?1, value FROM json_each(?2)
                    WHERE EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?1) ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                    SyncDocStoreEnum.FAMILY,
                    JSON.stringify(syncIds)
                ),
            markAllCopies: change(
                'sync_outbox',
                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT 'Copy', ?1, sync_id FROM sync_record
                WHERE sync_zone = ?2 AND EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?1) ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                SyncDocStoreEnum.FAMILY,
                SyncDocStoreEnum.OWN
            ),
            findMarkedCopies: (limit: number) =>
                Effect.filterOrElse(findMarks(false, limit), isNotEmptyArray, () => findMarks(true, limit)),
            forgetCopyMarks: change('sync_outbox', 'DELETE FROM sync_outbox WHERE sync_zone = ?', SyncDocStoreEnum.FAMILY)
        };
    })
}) {
    static readonly layer = Layer.effect(SyncDocRepository, SyncDocRepository.make).pipe(Layer.provide(SyncRecordRepository.layer));
}
