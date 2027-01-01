import {
    CategorySourceEnum,
    Db,
    PERSONAL_SYNC_ZONE,
    SyncRecordTypeEnum,
    TransactionUpdatedByEnum,
    SyncDocStoreEnum,
    SYNC_SHARING_ID
} from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNumber, isString } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { CloudSyncInstallId } from '../../engine/port/cloud-sync-install-id.port';
import { readChangedColumns } from '../../outbox/utils/read-changed-columns.util';
import { SYNC_CLAIM_NAMES } from '../constant/sync-claim-names.constant';
import { SYNC_RECORD_ORDER } from '../constant/sync-record-order.constant';
import { SYNC_REQUIRED_TABLES } from '../constant/sync-required-tables.constant';
import { SYNC_UNIT_COLUMNS } from '../constant/sync-unit-columns.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { SYNC_VALUATION_FIELDS } from '../constant/sync-valuation-fields.constant';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { SyncMarkRepository } from '../repository/sync-mark.repository';
import { buildSyncMergeGraph } from '../utils/build-sync-merge-graph.util';
import { getMergeParent } from '../utils/get-merge-parent.util';
import { isSyncDocGone } from '../utils/is-sync-doc-gone.util';
import { keepMissingReferences } from '../utils/keep-missing-references.util';
import { listMergeSources } from '../utils/list-merge-sources.util';
import { listSyncClaims } from '../utils/list-sync-claims.util';
import { listSyncReferences } from '../utils/list-sync-references.util';
import { omitSyncFields } from '../utils/omit-sync-fields.util';
import { pickLaterSyncUnits } from '../utils/pick-later-sync-units.util';
import { projectSyncFields } from '../utils/project-sync-fields.util';
import { readSyncLines } from '../utils/read-sync-lines.util';
import { resolveSyncAccounts } from '../utils/resolve-sync-accounts.util';
import { splitSyncUnits } from '../utils/split-sync-units.util';

import { SyncRowReader } from './sync-row-reader.service';
import { SyncRowWriter } from './sync-row-writer.service';
import { SyncTransferMoveService } from './sync-transfer-move.service';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncEditAuthorInterface } from '../interface/sync-edit-author.interface';
import type { SyncRowStateInterface } from '../interface/sync-row-state.interface';
import type { SyncStoredDocInterface } from '../interface/sync-stored-doc.interface';
import type { SyncDocType } from '../type/sync-doc.type';
import type { SyncMergeGraphType } from '../type/sync-merge-graph.type';

export class SyncOwnRecordService extends Context.Service<SyncOwnRecordService>()('@budgie/cloud-sync/SyncOwnRecordService', {
    make: Effect.gen(function* () {
        const docRepository = yield* SyncDocRepository;
        const markRepository = yield* SyncMarkRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const rowReader = yield* SyncRowReader;
        const rowWriter = yield* SyncRowWriter;
        const transferMoves = yield* SyncTransferMoveService;
        const getInstallId = yield* CloudSyncInstallId;
        const batchSize = 200;
        const sharingRecordType = 'Sharing';
        const accountType: string = SyncRecordTypeEnum.ACCOUNT;
        const linkedUnits = new Set<string>([SYNC_UNIT.CORE, SYNC_UNIT.CATEGORY, SYNC_UNIT.INTO, SYNC_UNIT.GONE]);
        const userUnits = new Set<string>([SYNC_UNIT.GONE, SYNC_UNIT.INTO, ...Object.keys(SYNC_CLAIM_NAMES)]);

        const toComparableLines = (unit: EncodedSyncFieldsType) =>
            readSyncLines(unit['entries']).map(line => omitSyncFields(line, SYNC_VALUATION_FIELDS));

        const isSameSyncUnit = (unit: string, value: EncodedSyncFieldsType = {}, other: EncodedSyncFieldsType = {}): boolean =>
            unit === SYNC_UNIT.GONE
                ? isDefined(value['deletedAt']) === isDefined(other['deletedAt']) &&
                  (value['isRemoved'] !== true || other['isRemoved'] === true)
                : Equal.equals(omitSyncFields(value, ['entries']), omitSyncFields(other, ['entries'])) &&
                  (value['entries'] === other['entries'] || Equal.equals(toComparableLines(value), toComparableLines(other)));

        const readLimitChoice = (value: EncodedSyncFieldsType) => [
            value['deletedAt'],
            value['userEditedAt'],
            value['otherLimitUserEditedAt'],
            value['rolloverMode']
        ];

        const rankSyncUnit = (
            unit: string,
            value: EncodedSyncFieldsType,
            { isUser, now }: SyncEditAuthorInterface,
            [previousValue, [previousRank]]: NonNullable<SyncDocType[string]>
        ): number => {
            if (unit === SYNC_UNIT.CATEGORY) {
                const isUserCategory = value['categorySource'] === CategorySourceEnum.USER;

                return isUserCategory && (isDefined(value['categorySyncId']) || previousRank === 1) ? 1 : 0;
            }

            if (unit === 'otherLimit' || unit.startsWith('categoryLimits/')) {
                const isRemoved = unit !== 'otherLimit' && !isDefined(value['syncId']);
                const choice = readLimitChoice(value);
                const editedAt = isRemoved ? now : (choice.find(isNumber) ?? 0);

                return Equal.equals(choice, readLimitChoice(previousValue)) ? previousRank : Math.max(editedAt, previousRank + 1);
            }

            return isUser || userUnits.has(unit) ? 1 : 0;
        };

        const stampSyncUnits = (
            units: Readonly<Record<string, EncodedSyncFieldsType>>,
            doc: SyncDocType,
            author: SyncEditAuthorInterface
        ): SyncDocType =>
            Object.fromEntries(
                Object.entries(units).map(([unit, value]) => {
                    const previous = doc[unit] ?? [{}, [0, 0, author.device]];

                    return [
                        unit,
                        [value, [rankSyncUnit(unit, value, author, previous), Math.max(author.now, previous[1][1] + 1), author.device]]
                    ];
                })
            );

        const projectSyncRow = (recordType: string, syncId: string, doc: SyncDocType, graph: SyncMergeGraphType) => {
            const parent = graph.findParent(syncId);
            const fields = projectSyncFields(recordType, syncId, doc, graph);
            const units = splitSyncUnits(recordType, fields, {
                type: isDefined(parent) ? graph.findType(parent) : null,
                sources: isNotEmptyArray(listMergeSources(doc)) ? graph.listSources(syncId) : []
            });

            return { fields, units };
        };

        const findNeighbours = Effect.fnUntraced(function* (recordType: SyncAggregateRecordType, syncIds: readonly string[]) {
            const links = recordType === SyncRecordTypeEnum.TRANSACTION ? yield* docRepository.findLinks(syncIds) : [];
            const linked = [...new Set([...syncIds, ...links.flatMap(({ source, parent }) => [source, parent])])];
            const { docs, storedDocs, accounts } = yield* docRepository.findGroup(linked);

            return { syncIds: [...new Set([...linked, ...docs.keys()])], links, docs, storedDocs, accounts };
        });

        const findWholeGroup = Effect.fnUntraced(function* (recordType: SyncAggregateRecordType, start: readonly string[]) {
            let known = start.length;
            let group = yield* findNeighbours(recordType, start);

            while (group.syncIds.length > known) {
                known = group.syncIds.length;
                group = yield* findNeighbours(recordType, group.syncIds);
            }

            return group;
        });

        const saveWaiting = Effect.fnUntraced(function* (recordType: string, edits: ReadonlyMap<string, SyncDocType>) {
            const waiting = new Map(
                (yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, [...edits.keys()])).map(({ syncId, doc }) => [syncId, doc])
            );

            yield* docRepository.saveDocs(
                SyncDocStoreEnum.WAITING,
                [...edits]
                    .filter(([, edit]) => isNotEmptyArray(Object.keys(edit)))
                    .map(([syncId, edit]) => ({ syncId, recordType, doc: { ...waiting.get(syncId), ...edit }, tag: null }))
            );
        });

        const getDevice = Effect.map(getInstallId, installId => installId.slice(0, 8));

        const listDocClaims = (docs: readonly SyncDocType[]) =>
            docs.flatMap(doc => Object.values(doc).flatMap(cell => listSyncClaims(cell?.[0] ?? {})));

        const projectClaimants = Effect.fnUntraced(function* (claims: readonly string[], syncIds: readonly string[] = []) {
            const claimants = yield* docRepository.findClaims(claims);
            const { docs, recordTypes } = yield* docRepository.findGroup([
                ...new Set([...syncIds, ...claimants.map(({ syncId }) => syncId)])
            ]);
            const graph = buildSyncMergeGraph(docs);

            return [...docs].flatMap(([syncId, doc]) => {
                const recordType = recordTypes.get(syncId) ?? '';

                return recordType === sharingRecordType
                    ? []
                    : [{ syncId, recordType, fields: projectSyncFields(recordType, syncId, doc, graph) }];
            });
        });

        const absorbBatch = Effect.fnUntraced(function* (recordType: SyncAggregateRecordType, afterId: number) {
            const batch = yield* markRepository.findChanged(recordType, afterId, batchSize);

            if (isEmptyArray(batch)) {
                return { lastId: null, unreadable: [] };
            }

            const now = yield* Clock.currentTimeMillis;
            const device = yield* getDevice;
            const { syncIds, links, docs, storedDocs, accounts } = yield* findWholeGroup(
                recordType,
                batch.map(({ syncId }) => syncId)
            );
            const changes = yield* markRepository.findChanges(syncIds);
            const marks = new Map(changes.map(change => [change.syncId, readChangedColumns(change.changedColumns)]));
            const { rows, unreadable } = yield* rowReader.read(recordType, syncIds, links);
            const pending = yield* pendingRepository.findPendingByKeys(syncIds.map(syncId => ({ syncZone: PERSONAL_SYNC_ZONE, syncId })));
            const held = new Map(
                pending
                    .filter(row => [...SYNC_REQUIRED_TABLES, 'unreadable'].includes(row.missingRecordType))
                    .map(row => [row.syncId, row.missingRecordType])
            );
            const pendingIds = new Set(pending.map(({ syncId }) => syncId));
            const graph = buildSyncMergeGraph(docs);
            const projected = new Map([...docs].map(([syncId, doc]) => [syncId, projectSyncRow(recordType, syncId, doc, graph).units]));
            const project = (syncId: string) => projected.get(syncId) ?? {};
            const missing = yield* docRepository.findMissingIds(
                pending.flatMap(({ syncId }) => Object.values(project(syncId)).flatMap(listSyncReferences))
            );
            const readArchiveDate = (line: EncodedSyncFieldsType) =>
                Number(accounts.get(`${line['accountSyncId']}`)?.[SYNC_UNIT.GONE]?.[0]['deletedAt']);
            const readUnits = (syncId: string, row: SyncRowStateInterface): Readonly<Record<string, EncodedSyncFieldsType>> => {
                const doc = docs.get(syncId) ?? {};
                const expected = project(syncId);
                const waitingSources = graph.listSources(syncId).filter(source => held.has(source) && !row.sources.includes(source));
                const isMerge = isDefined(doc[SYNC_UNIT.CORE]) ? isNotEmptyArray(listMergeSources(doc)) : !row.isFold;
                const isRemoved =
                    recordType === SyncRecordTypeEnum.TRANSACTION &&
                    isDefined(row.fields['deletedAt']) &&
                    isDefined(expected[SYNC_UNIT.GONE]?.['deletedAt']) === isSyncDocGone(doc) &&
                    doc[SYNC_UNIT.GONE]?.[0]['isRemoved'] !== true &&
                    !readSyncLines(row.fields['entries']).some(
                        line => isDefined(line['deletedAt']) && !(Number(row.fields['deletedAt']) < readArchiveDate(line))
                    );
                const units = {
                    ...Object.fromEntries(
                        Object.entries(expected)
                            .filter(([unit]) => unit.includes('/'))
                            .map(([unit, value]) => [unit, listSyncReferences(value).some(key => missing.has(key)) ? value : {}])
                    ),
                    ...splitSyncUnits(recordType, row.fields, {
                        type: row.type,
                        sources: isMerge ? [...row.sources, ...waitingSources] : []
                    }),
                    ...(isRemoved && { [SYNC_UNIT.GONE]: { deletedAt: row.fields['deletedAt'], isRemoved } })
                };

                if (!docs.has(syncId)) {
                    return units;
                }

                return Object.fromEntries(
                    Object.entries(units).map(([unit, value]) => {
                        const kept = keepMissingReferences(value, missing, expected[unit]);
                        const parent = kept['consolidationParentTransactionSyncId'];
                        const isSameWaitingParent =
                            unit === SYNC_UNIT.INTO &&
                            isString(parent) &&
                            parent === expected[unit]?.['consolidationParentTransactionSyncId'] &&
                            (missing.has(parent) || held.has(parent));

                        return [unit, isSameWaitingParent ? expected[unit] : kept];
                    })
                );
            };
            const isArchivedWithAccount = (line: EncodedSyncFieldsType) => Number(line['deletedAt']) >= readArchiveDate(line);
            const omitArchive = (edit: SyncDocType): SyncDocType => {
                const { [SYNC_UNIT.CORE]: core, [SYNC_UNIT.GONE]: gone, ...units } = edit;

                if (!`${core?.[0]['entries']}`.includes('"deletedAt"')) {
                    return edit;
                }

                const lines = readSyncLines(core?.[0]['entries']);
                const isHidden = lines.some(isArchivedWithAccount) && lines.every(line => isDefined(line['deletedAt']));
                const entries = lines.map(line => omitSyncFields(line, isArchivedWithAccount(line) ? ['deletedAt'] : []));

                return isDefined(core) && isHidden
                    ? {
                          ...units,
                          [SYNC_UNIT.CORE]: [{ ...core[0], entries: JSON.stringify(entries) }, core[1]],
                          ...(gone?.[0]['isRemoved'] === true && { [SYNC_UNIT.GONE]: gone })
                      }
                    : edit;
            };
            const listChangedUnits = (syncId: string, actual: Readonly<Record<string, EncodedSyncFieldsType>>) => {
                const marked = docs.has(syncId) ? marks.get(syncId) : [];
                const heldFor = held.get(syncId);

                return Object.entries(actual).filter(([unit, value]) => {
                    const isLinked = recordType === SyncRecordTypeEnum.TRANSACTION && linkedUnits.has(unit);
                    const isMarked =
                        isDefined(marked) &&
                        (isEmptyArray(marked) ||
                            (SYNC_UNIT_COLUMNS[recordType].get(unit.split('/')[0]) ?? []).some(column => marked.includes(column)));

                    const isRetyped =
                        isMarked && unit === SYNC_UNIT.CORE && value['type'] !== storedDocs.get(syncId)?.[SYNC_UNIT.CORE]?.[0]['type'];

                    return (
                        (isMarked || ((isLinked || isDefined(SYNC_CLAIM_NAMES[unit])) && !isDefined(heldFor))) &&
                        !(isLinked && isDefined(heldFor) && SYNC_REQUIRED_TABLES.includes(heldFor)) &&
                        (isRetyped || !isSameSyncUnit(unit, value, project(syncId)[unit]))
                    );
                });
            };
            const actualUnits = new Map([...rows].map(([syncId, row]) => [syncId, readUnits(syncId, row)]));
            const edits = new Map<string, SyncDocType>();
            const readable = syncIds.filter(syncId => !unreadable.includes(syncId));

            for (const syncId of readable) {
                const doc = docs.get(syncId) ?? {};
                const actual = actualUnits.get(syncId);

                if (isDefined(actual)) {
                    const isUser =
                        recordType !== SyncRecordTypeEnum.TRANSACTION ||
                        actual['updatedBy']?.['updatedBy'] === TransactionUpdatedByEnum.USER;
                    const changed = Object.fromEntries(listChangedUnits(syncId, actual));

                    edits.set(syncId, pickLaterSyncUnits(stampSyncUnits(changed, doc, { isUser, now, device }), doc));
                } else if (marks.has(syncId) && docs.has(syncId) && doc[SYNC_UNIT.GONE]?.[0]['isRemoved'] !== true) {
                    const removed = {
                        [SYNC_UNIT.GONE]: { deletedAt: now, isRemoved: true },
                        ...(!isSyncDocGone(doc) && isDefined(doc['parentSyncId']) && { parentSyncId: {} })
                    };

                    edits.set(syncId, stampSyncUnits(removed, doc, { isUser: true, now, device }));
                }
            }

            const mergeEdits = () =>
                new Map([...docs, ...[...edits].map(([syncId, edit]) => [syncId, { ...docs.get(syncId), ...edit }] as const)]);
            const markedGraph = buildSyncMergeGraph(mergeEdits());
            const isFoldedAgain = (syncId: string) =>
                !graph.isRefund(syncId) &&
                !isDefined(graph.findParent(syncId)) &&
                !isDefined(actualUnits.get(syncId)?.[SYNC_UNIT.INTO]?.['consolidationParentTransactionSyncId']) &&
                isDefined(markedGraph.findParent(syncId));

            for (const syncId of [...actualUnits.keys()].filter(isFoldedAgain)) {
                edits.set(syncId, {
                    ...edits.get(syncId),
                    ...stampSyncUnits({ [SYNC_UNIT.INTO]: {} }, docs.get(syncId) ?? {}, { isUser: true, now, device })
                });
            }

            const edited =
                recordType === SyncRecordTypeEnum.TRANSACTION
                    ? resolveSyncAccounts(mergeEdits(), new Map(syncIds.map(syncId => [syncId, recordType])), accounts)
                    : mergeEdits();
            const editedGraph = buildSyncMergeGraph(edited);
            const isStoredAsRead = (syncId: string) => {
                const { [SYNC_UNIT.CORE]: core, [SYNC_UNIT.GONE]: gone, [SYNC_UNIT.INTO]: into } = edits.get(syncId) ?? {};

                return (
                    !docs.has(syncId) &&
                    !pendingIds.has(syncId) &&
                    (isDefined(core) || recordType !== SyncRecordTypeEnum.TRANSACTION) &&
                    core?.[0]['type'] === edited.get(syncId)?.[SYNC_UNIT.CORE]?.[0]['type'] &&
                    ![gone, into, rows.get(syncId)?.fields['consolidationType']].some(isDefined) &&
                    isEmptyArray(editedGraph.listSources(syncId))
                );
            };

            yield* saveWaiting(recordType, new Map([...edits].map(([syncId, edit]) => [syncId, omitArchive(edit)])));
            yield* markRepository.forgetChanges(PERSONAL_SYNC_ZONE, readable);
            yield* isNotEmptyArray(unreadable) ? markRepository.markUnreadable(recordType, unreadable) : Effect.void;
            yield* pendingRepository.removePendingBatch([
                ...readable
                    .filter(syncId => marks.has(syncId) && !actualUnits.has(syncId))
                    .map(syncId => ({ syncZone: PERSONAL_SYNC_ZONE, syncId })),
                ...[...edits]
                    .filter(
                        ([, edit]) => isDefined(edit[SYNC_UNIT.CORE]) || isDefined(edit[SYNC_UNIT.GONE]) || isDefined(edit[SYNC_UNIT.INTO])
                    )
                    .map(([syncId]) => ({ syncZone: SyncDocStoreEnum.OWN, syncId }))
            ]);
            const released = [...edits].map(([syncId, edit]) =>
                Object.fromEntries(Object.entries(docs.get(syncId) ?? {}).filter(([unit]) => isDefined(edit[unit])))
            );
            const debtEventIds = yield* docRepository.findDebtEventIds([...edits.keys()]);
            const claimants = (yield* projectClaimants(listDocClaims(released), debtEventIds)).filter(({ syncId }) => !docs.has(syncId));
            const changed = new Set((yield* markRepository.findChanges(claimants.map(({ syncId }) => syncId))).map(({ syncId }) => syncId));

            yield* rowWriter.write(
                PERSONAL_SYNC_ZONE,
                [
                    ...claimants.filter(({ syncId }) => !changed.has(syncId)),
                    ...readable
                        .filter(syncId => !isStoredAsRead(syncId))
                        .flatMap(syncId => {
                            const doc = edited.get(syncId) ?? {};
                            const actual = actualUnits.get(syncId);
                            const { fields, units: expected } = projectSyncRow(recordType, syncId, doc, editedGraph);
                            const isWritten = isDefined(actual)
                                ? pendingIds.has(syncId) ||
                                  (rows.get(syncId)?.fields['consolidationType'] ?? null) !== (fields['consolidationType'] ?? null) ||
                                  Object.keys({ ...actual, ...expected }).some(unit => !isSameSyncUnit(unit, actual[unit], expected[unit]))
                                : (pendingIds.has(syncId) && !isSyncDocGone(doc)) ||
                                  (recordType !== SyncRecordTypeEnum.TRANSACTION && edits.has(syncId));

                            return isWritten ? [{ syncId, recordType, fields }] : [];
                        })
                ],
                new Set(unreadable)
            );

            return { lastId: batch.at(-1)?.id ?? null, unreadable };
        });

        const absorb = Effect.fn('SyncOwnRecordService.absorb')(function* () {
            const unreadable = new Set<string>();
            let pausedAt = yield* Clock.currentTimeMillis;

            for (const recordType of SYNC_RECORD_ORDER) {
                let afterId: number | null = 0;

                while (isDefined(afterId)) {
                    const result: Effect.Success<ReturnType<typeof absorbBatch>> = yield* Db.transaction(absorbBatch(recordType, afterId));

                    result.unreadable.forEach(syncId => unreadable.add(syncId));
                    afterId = result.lastId;

                    if ((yield* Clock.currentTimeMillis) - pausedAt >= 1000) {
                        yield* Effect.sleep('100 millis');
                        pausedAt = yield* Clock.currentTimeMillis;
                    }
                }
            }

            return [...unreadable];
        });

        const confirm = Effect.fnUntraced(function* (incoming: readonly SyncStoredDocInterface[], isReceived: boolean = false) {
            const ids = incoming.map(({ syncId }) => syncId);
            const local = yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, ids);
            const own = yield* docRepository.findDocs(SyncDocStoreEnum.OWN, ids);
            const { records, waiting } = isReceived
                ? yield* transferMoves.merge(incoming, local, own)
                : { records: incoming, waiting: local };
            const confirmed = new Map(records.map(({ syncId, doc }) => [syncId, doc]));
            const syncIds = [...confirmed.keys()];
            const previous = [...waiting, ...own.filter(row => confirmed.has(row.syncId))];
            const changedIds = [...new Set([...syncIds, ...previous.map(({ doc }) => getMergeParent(doc)).filter(isDefined)])];
            const touched = [...changedIds, ...(yield* docRepository.findDebtEventIds(changedIds))];
            const endedIds = records
                .filter(({ recordType, doc }) => recordType === accountType && isDefined(doc[SYNC_UNIT.GONE]))
                .map(({ syncId }) => syncId);
            const open = waiting.map(row => ({
                ...row,
                doc: pickLaterSyncUnits(row.doc, confirmed.get(row.syncId) ?? {})
            }));

            const claims = listDocClaims([...records, ...previous].map(({ doc }) => doc));

            yield* docRepository.saveDocs(SyncDocStoreEnum.OWN, records);
            yield* docRepository.remove(SyncDocStoreEnum.WAITING, syncIds);
            yield* docRepository.saveDocs(
                SyncDocStoreEnum.WAITING,
                open.filter(({ doc }) => isNotEmptyArray(Object.keys(doc)))
            );
            yield* isNotEmptyArray(endedIds) || records.some(({ recordType }) => recordType === sharingRecordType)
                ? markRepository.markAllCopies
                : markRepository.markCopies([
                      ...touched,
                      ...ids.filter(id => !confirmed.has(id)),
                      ...(yield* docRepository.findClaims(claims, [SyncDocStoreEnum.OWN])).map(({ syncId }) => syncId)
                  ]);

            return { touched, claims, endedIds };
        });

        return {
            absorb,
            receive: Effect.fn('SyncOwnRecordService.receive')(function* (records: readonly SyncStoredDocInterface[]) {
                yield* absorb();

                yield* Db.transaction(
                    Effect.gen(function* () {
                        const unreadable = yield* absorb();
                        const resumedRecords = yield* transferMoves.resume(records);
                        const { touched, claims, endedIds } = yield* confirm(resumedRecords, true);
                        const named = isNotEmptyArray(endedIds) ? yield* docRepository.findNamingAccounts(endedIds) : [];
                        const debtEventIds = yield* docRepository.findDebtEventIds(named);
                        const projected = yield* projectClaimants(claims, [...touched, ...named, ...debtEventIds]);

                        yield* rowWriter.write(PERSONAL_SYNC_ZONE, projected, new Set(unreadable));
                    })
                );
            }),
            acknowledge: Effect.fn('SyncOwnRecordService.acknowledge')(function* (records: readonly SyncStoredDocInterface[]) {
                if (isNotEmptyArray(records)) {
                    yield* Db.transaction(
                        Effect.gen(function* () {
                            const own = yield* docRepository.findDocs(
                                SyncDocStoreEnum.OWN,
                                records.map(({ syncId }) => syncId)
                            );
                            const stored = new Map(own.map(({ syncId, doc }) => [syncId, doc]));

                            yield* confirm(
                                records.filter(({ syncId, doc }) =>
                                    isEmptyArray(Object.keys(pickLaterSyncUnits(stored.get(syncId) ?? {}, doc)))
                                )
                            );
                        })
                    );
                }
            }),
            findUploads: Effect.fn('SyncOwnRecordService.findUploads')(function* (
                limit: number,
                failedIds: readonly string[] = [],
                sentIds: readonly string[] = []
            ) {
                if ([...failedIds, ...sentIds].includes(SYNC_SHARING_ID)) {
                    return [];
                }

                const closing = (yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, [SYNC_SHARING_ID]))
                    .map(row => ({
                        ...row,
                        doc: Object.fromEntries(Object.entries(row.doc).filter(([, cell]) => !isDefined(cell?.[0]['member'])))
                    }))
                    .filter(({ doc }) => isNotEmptyArray(Object.keys(doc)));
                const waiting = isNotEmptyArray(closing) ? closing : yield* docRepository.findWaiting(limit, failedIds, sentIds);
                const own = new Map(
                    (yield* docRepository.findDocs(
                        SyncDocStoreEnum.OWN,
                        waiting.map(({ syncId }) => syncId)
                    )).map(row => [row.syncId, row])
                );

                return waiting.map(row => ({
                    ...row,
                    doc: { ...own.get(row.syncId)?.doc, ...row.doc },
                    tag: own.get(row.syncId)?.tag ?? null
                }));
            }),
            share: Effect.fn('SyncOwnRecordService.share')(function* (accountSyncId: string, member: string | null) {
                const now = yield* Clock.currentTimeMillis;
                const device = yield* getDevice;
                const stored = [
                    ...(yield* docRepository.findDocs(SyncDocStoreEnum.OWN, [SYNC_SHARING_ID])),
                    ...(yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, [SYNC_SHARING_ID]))
                ];
                const edit = stampSyncUnits(
                    { [accountSyncId]: isDefined(member) ? { member } : {} },
                    Object.fromEntries(stored.flatMap(({ doc }) => Object.entries(doc))),
                    { isUser: true, now, device }
                );

                yield* saveWaiting(sharingRecordType, new Map([[SYNC_SHARING_ID, edit]]));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncOwnRecordService, SyncOwnRecordService.make).pipe(
        Layer.provide([
            SyncDocRepository.layer,
            SyncMarkRepository.layer,
            SyncPendingRepository.layer,
            SyncRowReader.layer,
            SyncRowWriter.layer,
            SyncTransferMoveService.layer
        ])
    );
}
