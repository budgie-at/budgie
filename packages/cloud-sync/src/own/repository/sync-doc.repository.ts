import {
    Db,
    PERSONAL_SYNC_ZONE,
    SYNC_SHARING_ID,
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

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_COPY_SCHEMA, SYNC_DOC_SCHEMA } from '../constant/sync-doc-schema.constant';
import { SYNC_RECORD_ORDER } from '../constant/sync-record-order.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { getMergeParent } from '../utils/get-merge-parent.util';
import { listMergeSources } from '../utils/list-merge-sources.util';
import { listSyncClaims } from '../utils/list-sync-claims.util';
import { resolveSyncAccounts } from '../utils/resolve-sync-accounts.util';

import type { SyncMergeLinkRowInterface } from '../interface/sync-merge-link-row.interface';
import type { SyncStoredCopyInterface } from '../interface/sync-stored-copy.interface';
import type { SyncStoredDocInterface } from '../interface/sync-stored-doc.interface';
import type { SyncDocType } from '../type/sync-doc.type';
import type { SyncOwnStoreType } from '../type/sync-own-store.type';
import type { SQL } from 'drizzle-orm';

export class SyncDocRepository extends Context.Service<SyncDocRepository>()('@budgie/cloud-sync/SyncDocRepository', {
    make: Effect.gen(function* () {
        const recordRepository = yield* SyncRecordRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const docJson = Schema.fromJsonString(SYNC_DOC_SCHEMA);
        const copyJson = Schema.fromJsonString(SYNC_COPY_SCHEMA);
        const ownStores = [SyncDocStoreEnum.OWN, SyncDocStoreEnum.WAITING] as const;

        const toNestedJson = (text: string) => JSON.stringify(JSON.stringify(text)).slice(3, -3);

        const isListed = (syncIds: readonly string[]) =>
            sql`${SyncRecordEntityTable.syncId} IN (SELECT value FROM json_each(${JSON.stringify(syncIds)}))`;

        const heldTransfers = sql`SELECT 1 FROM sync_pending WHERE sync_zone = ${SyncDocStoreEnum.OWN}`;
        const isNotHeld = sql`NOT EXISTS (${heldTransfers} AND sync_id = ${SyncRecordEntityTable.syncId})`;
        const canShare = and(eq(SyncRecordEntityTable.syncId, SYNC_SHARING_ID), sql`NOT EXISTS (${heldTransfers})`);
        const isLabel = sql`${SyncRecordEntityTable.recordType} IN (${SyncRecordTypeEnum.CATEGORY}, ${SyncRecordTypeEnum.TAG})`;
        const isGoneAccount = sql`${SyncRecordEntityTable.syncId} IN (SELECT sync_id FROM sync_record
            WHERE record_type = ${SyncRecordTypeEnum.ACCOUNT} AND instr(payload, ${`"${SYNC_UNIT.GONE}":`}) > 0)`;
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
                    const copy = yield* Schema.decodeEffect(copyJson)(payload ?? '');

                    return { ...row, name: syncId, copy } satisfies SyncStoredCopyInterface;
                })
            ).pipe(Effect.orDie);

        const findDocs = (store: SyncDocStoreEnum, syncIds: readonly string[]) =>
            isEmptyArray(syncIds) ? Effect.succeed([]) : Effect.flatMap(findRows(store, isListed(syncIds)), readDocs);

        const mergeStores = Effect.fnUntraced(function* (stores: readonly SyncDocStoreEnum[], condition: SQL) {
            const rows = (yield* Effect.forEach(stores, store => Effect.flatMap(findRows(store, condition), readDocs))).flat();

            return rows.reduce((all, { syncId, doc }) => all.set(syncId, { ...all.get(syncId), ...doc }), new Map<string, SyncDocType>());
        });

        const readIds = (query: string, params: readonly string[]) =>
            Effect.map(Db.unsafeRead<{ readonly syncId: string }>(query, params), rows => rows.map(({ syncId }) => syncId));

        const readIdSet = (query: string, params: readonly string[]) => Effect.map(readIds(query, params), ids => new Set(ids));

        const findPointers = (stores: readonly SyncOwnStoreType[], parents: readonly string[]) =>
            readIds(
                `SELECT sync_id AS syncId FROM sync_record INDEXED BY sync_record_merge_parent_idx
                    WHERE sync_zone IN ('${SyncDocStoreEnum.OWN}', '${SyncDocStoreEnum.WAITING}') AND sync_zone IN (SELECT value FROM json_each(?1))
                        AND json_extract(payload, '$.INTO[0].consolidationParentTransactionSyncId') IN (SELECT value FROM json_each(?2))`,
                [JSON.stringify(stores), JSON.stringify(parents)]
            );

        return {
            findDocs,
            findGroup: Effect.fn('SyncDocRepository.findGroup')(function* (
                syncIds: readonly string[],
                stores: readonly SyncOwnStoreType[] = ownStores
            ) {
                const docs = new Map<string, SyncDocType>();
                const recordTypes = new Map<string, string>();
                const seen = new Set(syncIds);
                let wanted = [...seen];

                while (isNotEmptyArray(wanted)) {
                    const known = wanted;

                    for (const { syncId, recordType, doc } of (yield* Effect.forEach(stores, store => findDocs(store, known))).flat()) {
                        docs.set(syncId, { ...docs.get(syncId), ...doc });
                        recordTypes.set(syncId, recordType);
                    }

                    wanted = [
                        ...known.flatMap(syncId => [getMergeParent(docs.get(syncId)), ...listMergeSources(docs.get(syncId))]),
                        ...(yield* findPointers(stores, known))
                    ]
                        .filter(isDefined)
                        .filter(syncId => !seen.has(syncId));
                    wanted.forEach(syncId => seen.add(syncId));
                }

                const accounts = isNotEmptyArray(syncIds) ? yield* mergeStores(stores, isGoneAccount) : docs;

                return { docs: resolveSyncAccounts(docs, recordTypes, accounts), storedDocs: docs, recordTypes, accounts };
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
                const docs = yield* mergeStores(stores, isListed(named.flat().map(({ syncId }) => syncId)));

                return [...docs].flatMap(([syncId, doc]) =>
                    Object.values(doc)
                        .filter(isDefined)
                        .flatMap(([value, stamp]) => listSyncClaims(value).map(claim => ({ syncId, claim, stamp })))
                );
            }),
            takeHeldTransfers: (syncIds: readonly string[]) => Effect.flatMap(pendingRepository.takeHeldTransfers(syncIds), readDocs),
            findWaiting: Effect.fn('SyncDocRepository.findWaiting')(function* (
                limit: number,
                failedIds: readonly string[],
                sentIds: readonly string[]
            ) {
                const skippedIds = [...failedIds, ...sentIds];
                const steps = [
                    and(isLabel, not(isNamedForFamily)),
                    and(not(isLabel), ne(SyncRecordEntityTable.syncId, SYNC_SHARING_ID)),
                    isLabel,
                    ...(isEmptyArray(skippedIds) ? [canShare] : [])
                ];

                for (const condition of steps) {
                    const rows = yield* findRows(SyncDocStoreEnum.WAITING, and(condition, not(isListed(skippedIds)), isNotHeld), limit);

                    if (isNotEmptyArray(rows)) {
                        return yield* readDocs(rows);
                    }

                    const unanswered = isEmptyArray(sentIds)
                        ? []
                        : yield* findRows(SyncDocStoreEnum.WAITING, and(condition, isListed(sentIds)), 1);

                    if (isNotEmptyArray(unanswered)) {
                        return [];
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
                readIdSet(
                    `SELECT value AS syncId FROM json_each(?1) WHERE EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?2
                        AND sync_id >= ?3 || '/' AND sync_id < ?3 || '0' AND instr(payload, value) > 0
                        AND json_extract(payload, '$.member') = ?4)`,
                    [JSON.stringify(syncIds), SyncDocStoreEnum.FAMILY, person, member]
                ),
            findAccountIds: (syncIds: readonly string[]) =>
                isEmptyArray(syncIds)
                    ? Effect.succeed([])
                    : Effect.map(
                          Db.unsafeRead<{ readonly id: number }>(
                              `SELECT id FROM accounts WHERE sync_zone = ?1 AND (sync_id IN (SELECT value FROM json_each(?2)) OR id IN (
                            SELECT line.account_id FROM transaction_entries line INNER JOIN transactions item
                                ON item.id = COALESCE(line.original_transaction_id, line.transaction_id)
                            WHERE item.sync_zone = ?1 AND item.sync_id IN (SELECT value FROM json_each(?2))))`,
                              [PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)]
                          ),
                          rows => rows.map(({ id }) => id)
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
                Db.query(db =>
                    db.delete(SyncRecordEntityTable).where(and(eq(SyncRecordEntityTable.syncZone, store), isListed(syncIds)))
                ).pipe(Effect.asVoid),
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
                readIds(
                    `SELECT sync_id AS syncId FROM sync_record WHERE sync_zone IN (SELECT value FROM json_each(?1)) AND record_type = ?2
                        AND json_extract(payload, '$.CORE[0].transactionSyncId') IN (SELECT value FROM json_each(?3))`,
                    [JSON.stringify(ownStores), SyncRecordTypeEnum.DEBT_EVENT, JSON.stringify(transactionSyncIds)]
                ),
            findNamingAccounts: (accountSyncIds: readonly string[]) =>
                readIds(
                    `WITH RECURSIVE named(id) AS MATERIALIZED (SELECT value FROM json_each(?3) UNION SELECT sync_id FROM sync_record INNER JOIN named
                            ON json_extract(payload, '$.parentSyncId[0].parentSyncId') = named.id WHERE record_type = ?2 AND sync_zone IN (SELECT value FROM json_each(?1)))
                        SELECT DISTINCT sync_id AS syncId FROM sync_record WHERE sync_zone IN (SELECT value FROM json_each(?1)) AND EXISTS (SELECT 1 FROM named WHERE instr(payload, named.id) > 0)`,
                    [JSON.stringify(ownStores), SyncRecordTypeEnum.ACCOUNT, JSON.stringify(accountSyncIds)]
                ),
            findMissingIds: (syncIds: readonly string[]) =>
                readIdSet(
                    `SELECT value AS syncId FROM json_each(?2) WHERE ${SYNC_RECORD_ORDER.map(
                        recordType =>
                            `NOT EXISTS (SELECT 1 FROM ${SYNC_RECORD_DEFINITIONS[recordType].parent.tableName} WHERE sync_zone = ?1 AND sync_id = value)`
                    ).join(' AND ')}`,
                    [PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)]
                )
        };
    })
}) {
    static readonly layer = Layer.effect(SyncDocRepository, SyncDocRepository.make).pipe(
        Layer.provide([SyncRecordRepository.layer, SyncPendingRepository.layer])
    );
}
