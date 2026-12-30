import {
    CategorySourceEnum,
    Db,
    PERSONAL_SYNC_ZONE,
    RuleActionTypeEnum,
    SyncRecordTypeEnum,
    TransactionConsolidationRepository,
    TransactionUpdatedByEnum,
    isPreExistingCanonical,
    SyncDocStoreEnum,
    SYNC_SHARING_ID
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';
import * as Result from 'effect/Result';

import { isDefined, isEmptyArray, isNotEmptyArray, isNumber, isString } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { CloudSyncInstallId } from '../../engine/port/cloud-sync-install-id.port';
import { encodeSyncAggregate } from '../../mapping/utils/encode-sync-aggregate.util';
import { readChangedColumns } from '../../outbox/utils/read-changed-columns.util';
import { SyncAggregateLoader } from '../../upload/service/sync-aggregate-loader.service';
import { SYNC_CLAIM_NAMES } from '../constant/sync-claim-names.constant';
import { SYNC_RECORD_ORDER } from '../constant/sync-record-order.constant';
import { SYNC_REQUIRED_TABLES } from '../constant/sync-required-tables.constant';
import { SYNC_UNIT_COLUMNS } from '../constant/sync-unit-columns.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { buildSyncMergeGraph } from '../utils/build-sync-merge-graph.util';
import { getMergeParent } from '../utils/get-merge-parent.util';
import { isLaterSyncStamp } from '../utils/is-later-sync-stamp.util';
import { isSyncDocGone } from '../utils/is-sync-doc-gone.util';
import { listMergeSources } from '../utils/list-merge-sources.util';
import { listSyncClaims } from '../utils/list-sync-claims.util';
import { listSyncReferences } from '../utils/list-sync-references.util';
import { omitSyncFields } from '../utils/omit-sync-fields.util';
import { pickLeavingFirst } from '../utils/pick-leaving-first.util';
import { projectSyncFields } from '../utils/project-sync-fields.util';
import { readSyncLines } from '../utils/read-sync-lines.util';
import { splitSyncUnits } from '../utils/split-sync-units.util';

import { SyncRowWriter } from './sync-row-writer.service';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';
import type { SyncEditAuthorInterface } from '../interface/sync-edit-author.interface';
import type { SyncMergeLinkRowInterface } from '../interface/sync-merge-link-row.interface';
import type { SyncRowStateInterface } from '../interface/sync-row-state.interface';
import type { SyncStoredDocInterface } from '../interface/sync-stored-doc.interface';
import type { SyncDocType } from '../type/sync-doc.type';
import type { SyncMergeGraphType } from '../type/sync-merge-graph.type';

export class SyncOwnRecordService extends Context.Service<SyncOwnRecordService>()('@budgie/cloud-sync/SyncOwnRecordService', {
    make: Effect.gen(function* () {
        const docRepository = yield* SyncDocRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const aggregateLoader = yield* SyncAggregateLoader;
        const rowWriter = yield* SyncRowWriter;
        const consolidationRepository = yield* TransactionConsolidationRepository;
        const getInstallId = yield* CloudSyncInstallId;
        const batchSize = 500;
        const sharingRecordType = 'Sharing';
        const copiedForAllTypes = new Set<string>([sharingRecordType, SyncRecordTypeEnum.ACCOUNT]);
        const linkedUnits = new Set<string>([SYNC_UNIT.CORE, SYNC_UNIT.CATEGORY, SYNC_UNIT.INTO]);
        const userUnits = new Set<string>([SYNC_UNIT.GONE, SYNC_UNIT.INTO, ...Object.keys(SYNC_CLAIM_NAMES)]);

        const pickLaterSyncUnits = (doc: SyncDocType, other: SyncDocType): SyncDocType =>
            Object.fromEntries(
                Object.entries(doc).filter(([unit, cell]) => {
                    const otherCell = other[unit];

                    return isDefined(cell) && (!isDefined(otherCell) || isLaterSyncStamp(cell[1], otherCell[1]));
                })
            );

        const omitUnknownUnits = (doc: SyncDocType): SyncDocType =>
            Object.fromEntries(Object.entries(doc).filter(([, cell]) => cell?.[1][1] !== 0));

        const valuationFields = ['baseInstrumentCode', 'baseInstrumentCodeDefinition', 'baseExchangeRate', 'baseAmount'];

        const toComparable = (unit: EncodedSyncFieldsType) => ({
            ...unit,
            entries: readSyncLines(unit['entries']).map(line => omitSyncFields(line, valuationFields))
        });

        const isSameSyncUnit = (unit: string, value: EncodedSyncFieldsType = {}, other: EncodedSyncFieldsType = {}): boolean =>
            unit === SYNC_UNIT.GONE
                ? isDefined(value['deletedAt']) === isDefined(other['deletedAt'])
                : Equal.equals(toComparable(value), toComparable(other));

        const readLimitEdit = (value: EncodedSyncFieldsType) =>
            [value['deletedAt'], value['userEditedAt'], value['otherLimitUserEditedAt']].find(isNumber);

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
                const editedAt = isRemoved ? now : readLimitEdit(value);

                return editedAt === readLimitEdit(previousValue) ? previousRank : Math.max(editedAt ?? 0, previousRank + 1);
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

        const keepInFields = (
            fields: EncodedSyncFieldsType,
            missing: ReadonlySet<string>,
            expected: EncodedSyncFieldsType = {}
        ): EncodedSyncFieldsType => ({
            ...Object.fromEntries(Object.entries(expected).filter(([, value]) => isString(value) && missing.has(value))),
            ...fields
        });

        const keepMissingReferences = (
            fields: EncodedSyncFieldsType,
            missing: ReadonlySet<string>,
            expected: EncodedSyncFieldsType = {}
        ): EncodedSyncFieldsType => {
            const expectedLines = new Map(readSyncLines(expected['entries']).map(line => [line['syncId'], line]));
            const hasPrimaryTag = readSyncLines(fields['tags']).some(tag => tag['isPrimary'] === true);
            const missingLines = ['tags', 'actions'].flatMap(field => {
                const current = readSyncLines(fields[field]);
                const isReplaced = ({ type }: EncodedSyncFieldsType) =>
                    isDefined(type) && type !== RuleActionTypeEnum.ADD_TAG && current.some(line => line['type'] === type);
                const waiting = readSyncLines(expected[field])
                    .filter(line => listSyncReferences(line).some(syncId => missing.has(syncId)) && !isReplaced(line))
                    .map(line => (hasPrimaryTag ? { ...line, isPrimary: false } : line));
                const lines = Arr.sort(
                    [...current, ...waiting],
                    Order.mapInput(Order.String, (line: EncodedSyncFieldsType) => `${line['syncId']}`)
                );

                return isNotEmptyArray(waiting) ? [[field, JSON.stringify(lines)]] : [];
            });

            return {
                ...keepInFields(fields, missing, expected),
                ...(isDefined(fields['entries']) && {
                    entries: JSON.stringify(
                        readSyncLines(fields['entries']).map(line => keepInFields(line, missing, expectedLines.get(line['syncId'])))
                    )
                }),
                ...Object.fromEntries(missingLines)
            };
        };

        const readRows = Effect.fnUntraced(function* (
            recordType: SyncAggregateRecordType,
            syncIds: readonly string[],
            links: readonly SyncMergeLinkRowInterface[]
        ) {
            const rows = new Map<string, SyncRowStateInterface>();
            const unreadable: string[] = [];
            const loaded = yield* aggregateLoader.load(
                recordType,
                syncIds.map(syncId => ({ targetZone: PERSONAL_SYNC_ZONE, syncId }))
            );
            const linesByOwner = Arr.groupBy(
                loaded.flatMap<SyncRowInputType>(([, aggregate]) => aggregate?.children['transaction_entries'] ?? []),
                line => `${Number(line['originalTransactionId'] ?? line['transactionId'])}`
            );
            const aggregates = loaded
                .map(([, aggregate]) => aggregate)
                .filter(isDefined)
                .map(aggregate => ({
                    ...aggregate,
                    children: {
                        ...aggregate.children,
                        ...(recordType === SyncRecordTypeEnum.TRANSACTION && {
                            transaction_entries: linesByOwner[`${Number(aggregate.parent['id'])}`] ?? []
                        })
                    }
                }));
            const resolver = yield* aggregateLoader.buildResolver(aggregates);
            const linksByParent = Arr.groupBy(links, ({ parent }) => parent);
            const linksBySource = new Map(links.map(link => [link.source, link]));

            for (const aggregate of aggregates) {
                const { syncId } = aggregate.parent;
                const encoded = encodeSyncAggregate(aggregate, resolver);

                if (isString(syncId) && Result.isSuccess(encoded)) {
                    const sources = linksByParent[syncId] ?? [];
                    const isFold =
                        sources.some(isPreExistingCanonical) ||
                        (isNotEmptyArray(sources) && (yield* consolidationRepository.isRetypedTransfer(Number(aggregate.parent['id']))));

                    rows.set(syncId, {
                        fields: encoded.success[0].encryptedFields,
                        type: linksBySource.get(syncId)?.consolidationType ?? null,
                        sources: sources.map(({ source }) => source),
                        isFold
                    });
                } else if (isString(syncId)) {
                    unreadable.push(syncId);
                }
            }

            return { rows, unreadable };
        });

        const findNeighbours = Effect.fnUntraced(function* (recordType: SyncAggregateRecordType, syncIds: readonly string[]) {
            const links = recordType === SyncRecordTypeEnum.TRANSACTION ? yield* docRepository.findLinks(syncIds) : [];
            const linked = [...new Set([...syncIds, ...links.flatMap(({ source, parent }) => [source, parent])])];
            const { docs } = yield* docRepository.findGroup(linked);

            return { syncIds: [...new Set([...linked, ...docs.keys()])], links, docs };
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
            docs.flatMap(doc =>
                Object.values(doc)
                    .filter(isDefined)
                    .flatMap(([value]) => listSyncClaims(value))
            );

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
            const batch = yield* docRepository.findChanged(recordType, afterId, batchSize);

            if (isEmptyArray(batch)) {
                return { lastId: null, unreadable: [] };
            }

            const now = yield* Clock.currentTimeMillis;
            const device = yield* getDevice;
            const { syncIds, links, docs } = yield* findWholeGroup(
                recordType,
                batch.map(({ syncId }) => syncId)
            );
            const changes = yield* docRepository.findChanges(syncIds);
            const marks = new Map(changes.map(change => [change.syncId, readChangedColumns(change.changedColumns)]));
            const { rows, unreadable } = yield* readRows(recordType, syncIds, links);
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
            const readUnits = (syncId: string, row: SyncRowStateInterface) => {
                const doc = docs.get(syncId);
                const expected = project(syncId);
                const waitingSources = graph.listSources(syncId).filter(source => held.has(source) && !row.sources.includes(source));
                const isMerge = isDefined(doc?.[SYNC_UNIT.CORE]) ? isNotEmptyArray(listMergeSources(doc)) : !row.isFold;
                const units = {
                    ...Object.fromEntries(
                        Object.entries(expected)
                            .filter(([unit]) => unit.includes('/'))
                            .map(([unit, value]) => [unit, listSyncReferences(value).some(key => missing.has(key)) ? value : {}])
                    ),
                    ...splitSyncUnits(recordType, row.fields, {
                        type: row.type,
                        sources: isMerge ? [...row.sources, ...waitingSources] : []
                    })
                };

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
            const isMarked = (syncId: string, unit: string) => {
                const marked = marks.get(syncId);

                return (
                    isDefined(marked) &&
                    (isEmptyArray(marked) ||
                        (SYNC_UNIT_COLUMNS[recordType].get(unit.split('/')[0]) ?? []).some(column => marked.includes(column)))
                );
            };
            const listChangedUnits = (syncId: string, actual: Readonly<Record<string, EncodedSyncFieldsType>>) => {
                const heldFor = held.get(syncId);

                return Object.entries(actual).filter(([unit, value]) => {
                    const isLinked = recordType === SyncRecordTypeEnum.TRANSACTION && linkedUnits.has(unit);
                    return (
                        (!docs.has(syncId) || isMarked(syncId, unit) || ((isLinked || isDefined(SYNC_CLAIM_NAMES[unit])) && !isDefined(heldFor))) &&
                        !(isLinked && isDefined(heldFor) && SYNC_REQUIRED_TABLES.includes(heldFor)) &&
                        !isSameSyncUnit(unit, value, project(syncId)[unit])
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
                    const isEmptied = recordType === SyncRecordTypeEnum.TRANSACTION && !isDefined(actual[SYNC_UNIT.CORE]['entries']);
                    const signed = Object.fromEntries(
                        listChangedUnits(syncId, actual).map(([unit, value]) => [
                            unit,
                            unit === SYNC_UNIT.GONE && isEmptied && isDefined(value['deletedAt']) ? { ...value, isRemoved: true } : value
                        ])
                    );

                    const stamped = Object.entries(stampSyncUnits(signed, doc, { isUser, now, device })).map(
                        ([unit, cell]): [string, SyncDocType[string]] =>
                            isDefined(cell) && !docs.has(syncId) && !isMarked(syncId, unit)
                                ? [unit, [cell[0], [0, 0, device]]]
                                : [unit, cell]
                    );

                    edits.set(syncId, pickLaterSyncUnits(Object.fromEntries(stamped), doc));
                } else if (marks.has(syncId) && docs.has(syncId) && doc[SYNC_UNIT.GONE]?.[0]['isRemoved'] !== true) {
                    edits.set(
                        syncId,
                        stampSyncUnits({ [SYNC_UNIT.GONE]: { deletedAt: now, isRemoved: true } }, doc, { isUser: true, now, device })
                    );
                }
            }

            const mergeEdits = () =>
                new Map([...docs, ...[...edits].map(([syncId, edit]) => [syncId, { ...docs.get(syncId), ...edit }] as const)]);
            let edited = mergeEdits();
            let editedGraph = buildSyncMergeGraph(edited);
            const isFoldedAgain = (syncId: string) =>
                !graph.isRefund(syncId) &&
                !isDefined(graph.findParent(syncId)) &&
                !isDefined(actualUnits.get(syncId)?.[SYNC_UNIT.INTO]?.['consolidationParentTransactionSyncId']) &&
                isDefined(editedGraph.findParent(syncId));

            for (const syncId of [...actualUnits.keys()].filter(isFoldedAgain)) {
                edits.set(syncId, {
                    ...edits.get(syncId),
                    ...stampSyncUnits({ [SYNC_UNIT.INTO]: {} }, docs.get(syncId) ?? {}, { isUser: true, now, device })
                });
            }

            edited = mergeEdits();
            editedGraph = buildSyncMergeGraph(edited);

            yield* saveWaiting(recordType, edits);
            yield* docRepository.forgetChanges(PERSONAL_SYNC_ZONE, readable);
            yield* pendingRepository.removePendingBatch(
                readable
                    .filter(syncId => marks.has(syncId) && !actualUnits.has(syncId))
                    .map(syncId => ({ syncZone: PERSONAL_SYNC_ZONE, syncId }))
            );
            const released = [...edits].map(([syncId, edit]) =>
                Object.fromEntries(Object.entries(docs.get(syncId) ?? {}).filter(([unit]) => isDefined(edit[unit])))
            );
            const debtEventIds = yield* docRepository.findDebtEventIds([...edits.keys()]);
            const claimants = (yield* projectClaimants(listDocClaims(released), debtEventIds)).filter(({ syncId }) => !docs.has(syncId));
            const changed = new Set((yield* docRepository.findChanges(claimants.map(({ syncId }) => syncId))).map(({ syncId }) => syncId));

            yield* rowWriter.write(
                PERSONAL_SYNC_ZONE,
                [
                    ...claimants.filter(({ syncId }) => !changed.has(syncId)),
                    ...readable.flatMap(syncId => {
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

            for (const recordType of SYNC_RECORD_ORDER) {
                let afterId: number | null = 0;

                while (isDefined(afterId)) {
                    const result: Effect.Success<ReturnType<typeof absorbBatch>> = yield* Db.transaction(absorbBatch(recordType, afterId));

                    result.unreadable.forEach(syncId => unreadable.add(syncId));
                    afterId = result.lastId;
                }
            }

            return [...unreadable];
        });

        const confirm = Effect.fnUntraced(function* (records: readonly SyncStoredDocInterface[]) {
            const syncIds = records.map(({ syncId }) => syncId);
            const waiting = yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, syncIds);
            const previous = [...waiting, ...(yield* docRepository.findDocs(SyncDocStoreEnum.OWN, syncIds))];
            const touched = [...new Set([...syncIds, ...previous.map(({ doc }) => getMergeParent(doc)).filter(isDefined)])];
            const confirmed = new Map(records.map(({ syncId, doc }) => [syncId, doc]));
            const open = waiting.map(row => ({
                ...row,
                doc: pickLaterSyncUnits(omitUnknownUnits(row.doc), confirmed.get(row.syncId) ?? {})
            }));

            const claims = listDocClaims([...records, ...previous].map(({ doc }) => doc));

            yield* docRepository.saveDocs(SyncDocStoreEnum.OWN, records);
            yield* docRepository.remove(SyncDocStoreEnum.WAITING, syncIds);
            yield* docRepository.saveDocs(
                SyncDocStoreEnum.WAITING,
                open.filter(({ doc }) => isNotEmptyArray(Object.keys(doc)))
            );
            yield* records.some(({ recordType }) => copiedForAllTypes.has(recordType))
                ? docRepository.markAllCopies
                : docRepository.markCopies([
                      ...touched,
                      ...(yield* docRepository.findDebtEventIds(touched)),
                      ...(yield* docRepository.findClaims(claims, [SyncDocStoreEnum.OWN])).map(({ syncId }) => syncId)
                  ]);

            return { touched, claims };
        });

        return {
            absorb,
            receive: Effect.fn('SyncOwnRecordService.receive')(function* (records: readonly SyncStoredDocInterface[]) {
                yield* Db.transaction(
                    Effect.gen(function* () {
                        const unreadable = yield* absorb();
                        const { touched, claims } = yield* confirm(records);
                        const projected = yield* projectClaimants(claims, [
                            ...touched,
                            ...(yield* docRepository.findDebtEventIds(touched))
                        ]);

                        yield* rowWriter.write(PERSONAL_SYNC_ZONE, projected, new Set(unreadable));
                    })
                );
            }),
            acknowledge: (records: readonly SyncStoredDocInterface[]) => Db.transaction(confirm(records)),
            findUploads: Effect.fn('SyncOwnRecordService.findUploads')(function* (limit: number) {
                const closing = (yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, [SYNC_SHARING_ID]))
                    .map(row => ({
                        ...row,
                        doc: Object.fromEntries(Object.entries(row.doc).filter(([, cell]) => !isDefined(cell?.[0]['member'])))
                    }))
                    .filter(({ doc }) => isNotEmptyArray(Object.keys(doc)));
                const waiting = isNotEmptyArray(closing) ? closing : yield* docRepository.findWaiting(limit);
                const own = new Map(
                    (yield* docRepository.findDocs(
                        SyncDocStoreEnum.OWN,
                        waiting.map(({ syncId }) => syncId)
                    )).map(row => [row.syncId, row])
                );
                const uploads = waiting.map(row => ({
                    ...row,
                    doc: { ...own.get(row.syncId)?.doc, ...row.doc },
                    tag: own.get(row.syncId)?.tag ?? null
                }));
                const parentOf = (doc: SyncDocType = {}) => doc['parentSyncId']?.[0]['parentSyncId'];

                return pickLeavingFirst(uploads, ({ syncId, doc }) => ({
                    syncId,
                    before: parentOf(own.get(syncId)?.doc),
                    after: parentOf(doc)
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
            SyncPendingRepository.layer,
            SyncAggregateLoader.layer,
            SyncRowWriter.layer,
            TransactionConsolidationRepository.layer
        ])
    );
}
