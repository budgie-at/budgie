import {
    CategorySourceEnum,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SettingsRepository,
    SyncRecordTypeEnum,
    TransactionConsolidationTypeEnum,
    SyncDocStoreEnum,
    SYNC_SHARING_ID
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isString } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SYNC_LINE_KEYS } from '../constant/sync-line-keys.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { SyncMarkRepository } from '../repository/sync-mark.repository';
import { buildSyncMergeGraph } from '../utils/build-sync-merge-graph.util';
import { isSyncDocGone } from '../utils/is-sync-doc-gone.util';
import { listSyncReferences } from '../utils/list-sync-references.util';
import { omitSyncFields } from '../utils/omit-sync-fields.util';
import { projectSyncFields } from '../utils/project-sync-fields.util';
import { readSyncLines } from '../utils/read-sync-lines.util';

import { SyncOwnRecordService } from './sync-own-record.service';
import { SyncRowWriter } from './sync-row-writer.service';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncStoredCopyInterface } from '../interface/sync-stored-copy.interface';
import type { SyncDocType } from '../type/sync-doc.type';

export class SyncFamilyCopyService extends Context.Service<SyncFamilyCopyService>()('@budgie/cloud-sync/SyncFamilyCopyService', {
    make: Effect.gen(function* () {
        const docRepository = yield* SyncDocRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const markRepository = yield* SyncMarkRepository;
        const settingsRepository = yield* SettingsRepository;
        const ownRecordService = yield* SyncOwnRecordService;
        const rowWriter = yield* SyncRowWriter;
        const memberSuffix = '/member';
        const accountType: string = SyncRecordTypeEnum.ACCOUNT;
        const transactionType: string = SyncRecordTypeEnum.TRANSACTION;
        const budgetType: string = SyncRecordTypeEnum.BUDGET;
        const debtType: string = SyncRecordTypeEnum.DEBT_EVENT;
        const personOf = (name: string) => name.slice(0, name.indexOf('/'));
        const memberNameOf = (person: string) => `${person}${memberSuffix}`;
        const isOfPerson = (name: string) => ![PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].includes(personOf(name));
        const syncIdOf = (name: string) => name.slice(name.indexOf('/') + 1);

        const privateFields = [
            'externalId',
            'importFingerprint',
            'rejectedGroups',
            'refundAutoPairDisabled',
            'consolidationParentTransactionSyncId',
            'consolidationType'
        ];

        const halfFields = ['type', 'operatedAt', 'createdAt', 'deletedAt', 'fromAccountSyncId', 'toAccountSyncId'];
        const halfLineFields = ['syncId', 'type', 'kind', 'accountSyncId', 'sequence', 'amount', 'deletedAt'];
        const pickFields = (fields: EncodedSyncFieldsType, names: readonly string[]): EncodedSyncFieldsType =>
            Object.fromEntries(Object.entries(fields).filter(([field]) => names.includes(field)));

        const labelTypes = new Set<string>([SyncRecordTypeEnum.CATEGORY, SyncRecordTypeEnum.TAG]);

        const omitRemovedLines = (fields: EncodedSyncFieldsType): EncodedSyncFieldsType => {
            const live = Object.fromEntries(
                Object.keys(SYNC_LINE_KEYS).map(field => [
                    field,
                    readSyncLines(fields[field]).filter(line => !isDefined(line['deletedAt']))
                ])
            );
            const limited = new Set(live['categoryLimits'].map(line => line['categorySyncId']));

            return {
                ...fields,
                categoryLimits: JSON.stringify(live['categoryLimits']),
                limitChanges: JSON.stringify(
                    live['limitChanges'].filter(({ categorySyncId }) => !isDefined(categorySyncId) || limited.has(categorySyncId))
                ),
                sinkingFunds: JSON.stringify(live['sinkingFunds'].map(line => omitSyncFields(line, ['recurringSeriesSyncId'])))
            };
        };

        const findSharedIds = Effect.fnUntraced(function* (member: string, stores: readonly SyncDocStoreEnum[]) {
            const sharing = yield* Effect.forEach(stores, store => docRepository.findDocs(store, [SYNC_SHARING_ID]));
            const cells = Object.fromEntries(sharing.flat().flatMap(({ doc }) => Object.entries(doc)));

            return Object.keys(cells).filter(syncId => cells[syncId]?.[0]['member'] === member);
        });

        const makeCopyBuilder = (
            docs: ReadonlyMap<string, SyncDocType>,
            openIds: ReadonlySet<unknown>,
            namedIds: ReadonlySet<string>,
            projected: ReadonlyMap<string, EncodedSyncFieldsType>
        ) => {
            const graph = buildSyncMergeGraph(docs);

            const buildPaymentCopy = (syncId: string): EncodedSyncFieldsType | null => {
                const fields = projected.get(syncId) ?? {};
                const parent = graph.findParent(syncId);

                if (isSyncDocGone(docs.get(syncId) ?? {}) || !graph.isReal(syncId) || (isDefined(parent) && !graph.isRefund(syncId))) {
                    return null;
                }

                const lines = readSyncLines(fields['entries']);
                const openLines = lines.filter(line => openIds.has(line['accountSyncId']));
                const accountFields = ['fromAccountSyncId', 'toAccountSyncId', 'fundAccountSyncId', 'yieldSourceAccountSyncId'];
                const closedFields = accountFields.filter(field => isDefined(fields[field]) && !openIds.has(fields[field]));

                if (isEmptyArray(openLines)) {
                    return null;
                }

                const isHalf = openLines.length < lines.length || isNotEmptyArray(closedFields);
                const isParentOpen = isDefined(parent) && isDefined(buildPaymentCopy(parent));
                const hasOpenRefund = graph
                    .listSources(syncId)
                    .some(
                        source =>
                            graph.isRefund(source) &&
                            readSyncLines(docs.get(source)?.[SYNC_UNIT.CORE]?.[0]['entries']).some(line =>
                                openIds.has(line['accountSyncId'])
                            )
                    );

                return {
                    ...omitSyncFields(isHalf ? pickFields(fields, halfFields) : fields, [...privateFields, ...closedFields]),
                    ...(isHalf && { title: '', comment: '', exchangeRate: 1 }),
                    ...(isParentOpen && { consolidationParentTransactionSyncId: parent }),
                    ...(hasOpenRefund && { consolidationType: TransactionConsolidationTypeEnum.REFUND }),
                    entries: JSON.stringify(
                        openLines.map(line =>
                            isHalf
                                ? {
                                      ...pickFields(line, halfLineFields),
                                      exchangeRate: 1,
                                      categorySource: CategorySourceEnum.USER
                                  }
                                : omitSyncFields(line, ['externalId', 'providerBalance'])
                        )
                    )
                };
            };

            const buildSyncCopy = (recordType: string, syncId: string): EncodedSyncFieldsType | null => {
                const fields = projected.get(syncId) ?? {};

                if (recordType === accountType) {
                    return openIds.has(syncId) ? omitSyncFields(fields, ['integrationSyncId', 'parentSyncId']) : null;
                }

                if (labelTypes.has(recordType)) {
                    return namedIds.has(syncId) && fields['isDefault'] !== true ? fields : null;
                }

                if (recordType === budgetType) {
                    return openIds.has(syncId) ? omitRemovedLines(fields) : null;
                }

                if (recordType === debtType) {
                    const payment = fields['transactionSyncId'];
                    const isPaymentOpen = isString(payment) && isDefined(buildPaymentCopy(payment));

                    return openIds.has(fields['debtAccountSyncId']) && !isDefined(fields['deletedAt'])
                        ? omitSyncFields(fields, isPaymentOpen ? [] : ['transactionSyncId', 'transactionEntrySyncId'])
                        : null;
                }

                return recordType === transactionType ? buildPaymentCopy(syncId) : null;
            };

            return buildSyncCopy;
        };

        const findKnownPerson = Effect.map(settingsRepository.find, settings => settings?.cloudUserRecordName);
        const findPerson = findKnownPerson.pipe(Effect.flatMap(Effect.fromNullishOr), Effect.orDie);

        const findMember = Effect.fnUntraced(function* (person: string) {
            const [membership] = yield* docRepository.findCopies([memberNameOf(person)]);

            return isDefined(membership) ? membership.copy.member : null;
        });

        const showCopies = Effect.fnUntraced(function* (person: string, copies: readonly SyncStoredCopyInterface[]) {
            const member = yield* findMember(person);
            const isShown = ({ copy }: SyncStoredCopyInterface) => isDefined(copy.value) && copy.member === member;

            yield* rowWriter.remove(
                person,
                copies.filter(copy => !isShown(copy)).map(({ name }) => syncIdOf(name))
            );
            yield* rowWriter.write(
                person,
                copies
                    .filter(isShown)
                    .map(row => ({ syncId: syncIdOf(row.name), recordType: row.recordType, fields: row.copy.value ?? {} }))
            );
        });

        const saveCopies = Effect.fnUntraced(function* (me: string, records: readonly SyncStoredCopyInterface[]) {
            const mine = records.filter(({ name }) => personOf(name) === me);
            const before = yield* docRepository.findCopies(mine.map(({ name }) => name));

            yield* docRepository.saveCopies(records);
            yield* markRepository.markCopies([
                ...new Set([...before, ...mine].flatMap(({ copy }) => listSyncReferences(copy.value ?? {})))
            ]);
        });

        const buildUploads = Effect.fnUntraced(function* (me: string, member: string, marked: readonly string[]) {
            const own = [SyncDocStoreEnum.OWN] as const;
            const shared = yield* findSharedIds(member, own);
            const markedDocs = yield* docRepository.findDocs(SyncDocStoreEnum.OWN, marked);
            const payments = markedDocs.map(({ doc }) => doc[SYNC_UNIT.CORE]?.[0]['transactionSyncId']).filter(isString);
            const { docs, recordTypes } = yield* docRepository.findGroup([...new Set([...marked, ...payments, ...shared])], own);
            const openIds = new Set<unknown>(
                [...docs].filter(([syncId, doc]) => shared.includes(syncId) && !isSyncDocGone(doc)).map(([syncId]) => syncId)
            );
            const graph = buildSyncMergeGraph(docs);
            const projected = yield* rowWriter.keepOwnClaims(
                [...docs].map(([syncId, doc]) => {
                    const recordType = recordTypes.get(syncId) ?? '';

                    return { syncId, recordType, fields: projectSyncFields(recordType, syncId, doc, graph) };
                }),
                own
            );
            const labels = markedDocs.filter(({ recordType }) => labelTypes.has(recordType)).map(({ syncId }) => syncId);
            const namedIds = yield* docRepository.findNamedIds(me, member, labels);
            const heldIds = yield* pendingRepository.findHeldTransferIds(projected.map(({ syncId }) => syncId));
            const held = new Set(heldIds);
            const buildSyncCopy = makeCopyBuilder(
                docs,
                openIds,
                namedIds,
                new Map(projected.filter(({ syncId }) => !held.has(syncId)).map(({ syncId, fields }) => [syncId, fields]))
            );
            const syncIds = [...new Set([...marked, ...[...docs.keys()].filter(syncId => !shared.includes(syncId))])].filter(
                syncId => !['member', SYNC_SHARING_ID].includes(syncId)
            );
            const copies = yield* docRepository.findCopies(syncIds.map(syncId => `${me}/${syncId}`));
            const known = new Map(copies.map(copy => [copy.name, copy]));

            return syncIds.flatMap((syncId): readonly SyncStoredCopyInterface[] => {
                const name = `${me}/${syncId}`;
                const before = known.get(name);
                const recordType = recordTypes.get(syncId) ?? before?.recordType ?? '';
                const copy = {
                    value: buildSyncCopy(recordType, syncId),
                    member
                };
                const isDone = isDefined(before) ? Equal.equals(before.copy, copy) : !isDefined(copy.value);

                return isDone ? [] : [{ name, recordType, copy, tag: before?.tag ?? null }];
            });
        });

        return {
            memberNameOf,
            findPerson: findKnownPerson,
            findOtherPeople: Effect.fn('SyncFamilyCopyService.findOtherPeople')(function* () {
                const me = yield* findKnownPerson;
                const names = yield* docRepository.findCopyNames;

                return [...new Set(names.map(personOf))].filter(person => person !== me);
            }),
            findSharing: Effect.fn('SyncFamilyCopyService.findSharing')(function* () {
                const me = yield* findKnownPerson;
                const member = isDefined(me) ? yield* findMember(me) : null;
                const syncIds = isDefined(member) ? yield* findSharedIds(member, [SyncDocStoreEnum.OWN, SyncDocStoreEnum.WAITING]) : [];

                return { isMember: isDefined(member), syncIds };
            }),
            share: Effect.fn('SyncFamilyCopyService.share')(function* (accountSyncId: string, isShared: boolean) {
                const me = yield* findPerson;

                yield* Db.transaction(
                    Effect.gen(function* () {
                        const member = yield* findMember(me);

                        if (isDefined(member) || !isShared) {
                            yield* ownRecordService.share(accountSyncId, isShared ? member : null);
                        }
                    })
                );
            }),
            receive: Effect.fn('SyncFamilyCopyService.receive')(function* (
                received: readonly SyncStoredCopyInterface[],
                removedNames: readonly string[]
            ) {
                const me = yield* findPerson;
                const records = received.filter(({ name }) => isOfPerson(name));
                const deletedNames = removedNames.filter(isOfPerson);

                yield* Db.transaction(
                    Effect.gen(function* () {
                        const member = yield* findMember(me);
                        const names = [...records.map(({ name }) => name), ...deletedNames];
                        const changed = [...records, ...(yield* docRepository.findCopies(deletedNames))];
                        const deleted = new Set(deletedNames);

                        yield* saveCopies(me, records);
                        yield* docRepository.remove(SyncDocStoreEnum.FAMILY, deletedNames);

                        for (const [person, own] of Object.entries(Arr.groupBy(names, personOf))) {
                            if (person !== me) {
                                const gone = own.filter(name => deleted.has(name)).map(syncIdOf);
                                const isEverythingAffected = changed.some(
                                    ({ name, recordType, copy }) =>
                                        name.startsWith(`${person}/`) &&
                                        recordType !== transactionType &&
                                        (!labelTypes.has(recordType) || !isDefined(copy.value) || deleted.has(name))
                                );
                                const copies = isEverythingAffected
                                    ? yield* docRepository.findCopiesOf(person)
                                    : yield* docRepository.findCopies(own);

                                yield* rowWriter.remove(person, gone);
                                yield* showCopies(
                                    person,
                                    copies.filter(({ name }) => !name.endsWith(memberSuffix))
                                );
                            }
                        }

                        yield* member === (yield* findMember(me)) ? Effect.void : markRepository.markAllCopies;
                        yield* markRepository.markCopies(names.filter(name => name.startsWith(`${me}/`)).map(syncIdOf));
                    })
                );
            }),
            findUploads: Effect.fn('SyncFamilyCopyService.findUploads')(function* (
                limit: number,
                isSendable: (copy: SyncStoredCopyInterface) => boolean
            ) {
                const me = yield* findPerson;

                return yield* Db.transaction(
                    Effect.gen(function* () {
                        const member = yield* findMember(me);
                        let changed: readonly SyncStoredCopyInterface[] = [];
                        let sendable: readonly SyncStoredCopyInterface[] = [];
                        let batchSize = limit;
                        let marked = isDefined(member) ? yield* markRepository.findMarkedCopies(batchSize) : [];

                        while (isDefined(member) && isNotEmptyArray(marked)) {
                            const uploads = yield* buildUploads(me, member, marked);

                            changed = changed.concat(uploads);
                            sendable = changed.filter(isSendable);
                            yield* markRepository.forgetChanges(SyncDocStoreEnum.FAMILY, marked);
                            batchSize *= 2;
                            marked = isEmptyArray(sendable) ? yield* markRepository.findMarkedCopies(batchSize) : [];
                        }

                        yield* markRepository.markCopies(changed.map(({ name }) => syncIdOf(name)));

                        return sendable.slice(0, limit);
                    })
                );
            }),
            acknowledge: Effect.fn('SyncFamilyCopyService.acknowledge')(function* (records: readonly SyncStoredCopyInterface[]) {
                if (isNotEmptyArray(records)) {
                    const me = yield* findPerson;

                    yield* Db.transaction(saveCopies(me, records));
                }
            }),
            forget: Effect.fn('SyncFamilyCopyService.forget')(function* () {
                const me = yield* findKnownPerson;

                yield* Db.transaction(
                    Effect.gen(function* () {
                        const names = yield* docRepository.findCopyNames;

                        for (const [person, own] of Object.entries(Arr.groupBy(names, personOf))) {
                            yield* person === me ? Effect.void : rowWriter.remove(person, own.map(syncIdOf));
                        }

                        yield* docRepository.remove(SyncDocStoreEnum.FAMILY, names);
                        yield* markRepository.forgetCopyMarks;
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncFamilyCopyService, SyncFamilyCopyService.make).pipe(
        Layer.provide([
            SyncDocRepository.layer,
            SyncPendingRepository.layer,
            SyncMarkRepository.layer,
            SettingsRepository.layer,
            SyncOwnRecordService.layer,
            SyncRowWriter.layer
        ])
    );
}
