import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_SHARING_ID,
    SyncDocStoreEnum,
    SyncRecordTypeEnum,
    generateSyncId
} from '@budgie/contracts';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SyncApplyTracker } from '../../apply/utils/sync-apply-tracker.util';
import { SYNC_RECORD_MAX_BYTES } from '../../mapping/constant/sync-record-max-bytes.constant';
import { SYNC_COPY_SCHEMA, SYNC_DOC_SCHEMA } from '../../own/constant/sync-doc-schema.constant';
import { SyncDocRepository } from '../../own/repository/sync-doc.repository';
import { SyncFamilyCopyService } from '../../own/service/sync-family-copy.service';
import { SyncOwnRecordService } from '../../own/service/sync-own-record.service';
import { isSyncDocGone } from '../../own/utils/is-sync-doc-gone.util';
import { ICLOUD_DEFAULT_OWNER_NAME } from '../../transport/constant/icloud-default-owner-name.constant';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { CloudSyncErrorReasonEnum } from '../enum/cloud-sync-error-reason.enum';
import { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';
import { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import { CloudSyncTransportError } from '../error/cloud-sync-transport.error';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';
import { buildCloudSyncKey } from '../utils/build-cloud-sync-key.util';
import { isZoneGone } from '../utils/is-zone-gone.util';

import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { SyncStoredCopyInterface } from '../../own/interface/sync-stored-copy.interface';
import type { SyncStoredDocInterface } from '../../own/interface/sync-stored-doc.interface';
import type { ICloudFetchedDeletion } from '../../transport/interface/icloud-fetched-deletion.interface';
import type { ICloudFetchedRecord } from '../../transport/interface/icloud-fetched-record.interface';
import type { ICloudRecordId } from '../../transport/interface/icloud-record-id.interface';
import type { ICloudSentChangesEvent } from '../../transport/interface/icloud-sent-changes-event.interface';
import type { CloudSyncSwitchRecordInterface } from '../interface/cloud-sync-switch-record.interface';

export class CloudSyncOwnService extends Context.Service<CloudSyncOwnService>()('@budgie/cloud-sync/CloudSyncOwnService', {
    make: Effect.gen(function* () {
        const transport = yield* CloudSyncTransport;
        const stateStore = yield* CloudSyncStateStore;
        const ownRecordService = yield* SyncOwnRecordService;
        const familyCopyService = yield* SyncFamilyCopyService;
        const docRepository = yield* SyncDocRepository;
        const state = yield* CloudSyncSessionState;
        const uploadBatchSize = 200;
        const uploadWindowSize = 2000;
        const memberType = 'Member';
        const copyPrefix = 'copy/';
        const transactionType: string = SyncRecordTypeEnum.TRANSACTION;
        const automatedTables: Readonly<Record<string, string | undefined>> = {
            [SyncRecordTypeEnum.TRANSACTION]: 'transactions',
            [SyncRecordTypeEnum.RECURRING_SERIES]: 'recurring_series'
        };
        const DocSchema = Schema.fromJsonString(Schema.Struct({ recordType: Schema.String, doc: SYNC_DOC_SCHEMA }));
        const CopySchema = Schema.fromJsonString(Schema.Struct({ recordType: Schema.String, copy: SYNC_COPY_SCHEMA }));
        const SwitchSchema = Schema.fromJsonString(
            Schema.Struct({ zone: Schema.String, claimedAt: Schema.Finite, isDone: Schema.Boolean, lineageId: Schema.String })
        );

        const toWireName = (copyName: string) => `${copyPrefix}${copyName}`;
        const toCopyName = (recordName: string) => recordName.slice(copyPrefix.length);
        const toRecordId = (copyName: string): ICloudRecordId => ({
            zoneName: CLOUD_SYNC_RECORDS.familyZoneName,
            ownerName: state.zones.get(HOUSEHOLD_SYNC_ZONE)?.ownerName ?? ICLOUD_DEFAULT_OWNER_NAME,
            recordName: toWireName(copyName)
        });

        const findRecord = (scope: ICloudSyncScope, zoneName: string, recordName: string) =>
            transport.fetchRecord(scope, zoneName, recordName).pipe(Effect.catchIf(isZoneGone, () => Effect.succeed(null)));

        const findMember = (person: string) =>
            findRecord(
                state.scopeOf(HOUSEHOLD_SYNC_ZONE),
                CLOUD_SYNC_RECORDS.familyZoneName,
                toWireName(familyCopyService.memberNameOf(person))
            );

        const listNames = (label: string, keys: Iterable<string>) => {
            const prefix = buildCloudSyncKey(label, '');

            return [...keys].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
        };

        const listFailed = (label: string) => listNames(label, state.failedKeys);
        const isBusy = (label: string, sent: ReadonlyMap<string, unknown>) =>
            sent.size > 0 || state.pausedLabels.has(label) || isNotEmptyArray(listNames(label, state.quotaKeys));

        const reject = Effect.fnUntraced(function* (label: string, names: readonly string[]) {
            if (isNotEmptyArray(names)) {
                names.forEach(name => state.failedKeys.add(buildCloudSyncKey(label, name)));
                yield* state.patch({ blocked: CloudSyncStatusEnum.ERROR, errorReason: CloudSyncErrorReasonEnum.CHANGES_REJECTED });
            }
        });

        const failBatch = (record: ICloudFetchedRecord) => state.failedBatches.add(state.scopeOf(state.labelOf(record) ?? ''));

        const isUpdateRequired = Effect.fnUntraced(function* (records: readonly ICloudFetchedRecord[]) {
            const newer = records.filter(({ schemaVersion }) => schemaVersion > CLOUD_SYNC_RECORDS.docSchemaVersion);

            if (isNotEmptyArray(newer)) {
                newer.forEach(failBatch);
                yield* state.trackPausedZones(
                    newer.map(record => ({
                        syncZone: state.labelOf(record) ?? PERSONAL_SYNC_ZONE,
                        requiredSchemaVersion: record.schemaVersion
                    }))
                );
            }

            return isNotEmptyArray(newer);
        });

        const refuse = (record: ICloudFetchedRecord) => {
            state.failedKeys.add(buildCloudSyncKey(state.labelOf(record) ?? '', record.recordName));
            failBatch(record);

            return state.patch(state.failurePatch(CloudSyncStageEnum.SYNC, ICloudErrorCode.UNKNOWN));
        };

        const decode = Effect.fnUntraced(function* <A>(schema: Schema.Codec<A, string>, records: readonly ICloudFetchedRecord[]) {
            const decoded = yield* Effect.forEach(records, record =>
                Schema.decodeUnknownEffect(schema)(record.encryptedFields['doc']).pipe(
                    Effect.map(content => ({ ...content, name: record.recordName, tag: record.systemFields })),
                    Effect.tapError(error => Effect.andThen(Effect.logError(error), refuse(record))),
                    Effect.option
                )
            );

            return decoded.flatMap(Option.toArray);
        });

        const decodeDocs = (records: readonly ICloudFetchedRecord[]) =>
            Effect.map(decode(DocSchema, records), decoded =>
                decoded.map(({ name, ...row }): SyncStoredDocInterface => ({ ...row, syncId: name }))
            );

        const decodeCopies = (records: readonly ICloudFetchedRecord[]) =>
            Effect.map(decode(CopySchema, records), decoded =>
                decoded.map((row): SyncStoredCopyInterface => ({ ...row, name: toCopyName(row.name) }))
            );

        const toPayload = (
            zone: Pick<ICloudRecordId, 'zoneName' | 'ownerName'>,
            recordName: string,
            systemFields: string | null,
            content: object
        ) => ({
            zoneName: zone.zoneName,
            ownerName: zone.ownerName,
            recordName,
            recordType: CLOUD_SYNC_RECORDS.docRecordType,
            systemFields,
            schemaVersion: CLOUD_SYNC_RECORDS.docSchemaVersion,
            encryptedFields: { doc: JSON.stringify(content) }
        });

        const listDocRecords = <T extends Pick<ICloudFetchedDeletion, 'zoneName' | 'ownerName' | 'recordType'>>(
            records: readonly T[],
            label: string
        ) => records.filter(record => record.recordType === CLOUD_SYNC_RECORDS.docRecordType && state.labelOf(record) === label);

        const buildResult = Effect.fnUntraced(function* (
            docs: readonly SyncStoredDocInterface[],
            copies: readonly SyncStoredCopyInterface[]
        ) {
            const tracker = new SyncApplyTracker(false);

            for (const { syncId, recordType, doc } of docs) {
                const tableName = automatedTables[recordType];

                if (isSyncDocGone(doc)) {
                    tracker.addDeleted(recordType, syncId);
                } else if (isDefined(tableName)) {
                    tracker.addTouched(recordType, syncId, [[tableName, syncId]]);
                }
            }

            for (const { name, recordType } of copies.filter(copy => copy.recordType === transactionType)) {
                tracker.addTouched(recordType, name, [['transactions', name.slice(name.indexOf('/') + 1)]]);
            }

            const accountIds = yield* docRepository.findAccountIds(docs.map(({ syncId }) => syncId));

            tracker.addAccountIds(accountIds);

            return tracker.toResult(0, [], []);
        });

        const receiveCopies = Effect.fnUntraced(function* (copies: readonly SyncStoredCopyInterface[], removedNames: readonly string[]) {
            const person = yield* familyCopyService.findPerson;

            if ([...copies.map(({ name }) => name), ...removedNames].some(name => name.startsWith(`${person}/`))) {
                state.invalidateRead(ICloudSyncScope.PRIVATE);
            }

            yield* familyCopyService.receive(copies, removedNames);
        });

        const receiveDocs = Effect.fnUntraced(function* (docs: readonly SyncStoredDocInterface[]) {
            if (docs.some(({ syncId }) => syncId === SYNC_SHARING_ID)) {
                state.invalidateRead(ICloudSyncScope.PRIVATE);
            }

            yield* ownRecordService.receive(docs);
        });

        const receive = Effect.fn('CloudSyncOwnService.receive')(function* (
            records: readonly ICloudFetchedRecord[],
            deletions: readonly ICloudFetchedDeletion[]
        ) {
            const isFamilyFound = records.some(
                ({ zoneName, ownerName }) => zoneName === CLOUD_SYNC_RECORDS.familyZoneName && ownerName === ICLOUD_DEFAULT_OWNER_NAME
            );

            if (isFamilyFound && !state.zones.has(HOUSEHOLD_SYNC_ZONE) && !(yield* stateStore.read).isHouseholdCleanupPending) {
                yield* state.registerPrivateZone(HOUSEHOLD_SYNC_ZONE, CLOUD_SYNC_RECORDS.familyZoneName);
                yield* state.refreshZones();
            }

            const personal = listDocRecords(records, PERSONAL_SYNC_ZONE);
            const family = listDocRecords(records, HOUSEHOLD_SYNC_ZONE);

            if (yield* isUpdateRequired([...personal, ...family])) {
                return new SyncApplyTracker(false).toResult(0, [], []);
            }

            const docs = yield* decodeDocs(personal);
            const copies = yield* decodeCopies(family);
            const knownDocs = yield* docRepository.findDocs(
                SyncDocStoreEnum.OWN,
                docs.map(({ syncId }) => syncId)
            );
            const knownCopies = yield* docRepository.findCopies(copies.map(({ name }) => name));
            const known = new Set([
                ...knownDocs.map(({ syncId, tag }) => buildCloudSyncKey(syncId, `${tag}`)),
                ...knownCopies.map(({ name, tag }) => buildCloudSyncKey(name, `${tag}`))
            ]);
            const newDocs = docs.filter(({ syncId, tag }) => !known.has(buildCloudSyncKey(syncId, `${tag}`)));
            const newCopies = copies.filter(({ name, tag }) => !known.has(buildCloudSyncKey(name, `${tag}`)));
            const removedNames = listDocRecords(deletions, HOUSEHOLD_SYNC_ZONE).map(({ recordName }) => toCopyName(recordName));

            if (isNotEmptyArray(newDocs)) {
                yield* receiveDocs(newDocs);
            }

            if (isNotEmptyArray(newCopies) || isNotEmptyArray(removedNames)) {
                yield* receiveCopies(newCopies, removedNames);
            }

            return yield* buildResult(newDocs, newCopies);
        });

        const send = Effect.fnUntraced(function* <T>(
            label: string,
            sent: Map<string, T>,
            uploads: readonly { readonly name: string; readonly tag: string | null; readonly content: object; readonly row: T }[]
        ) {
            const zone = state.zones.get(label);

            if (!isDefined(zone)) {
                return;
            }

            const payloads = uploads
                .filter(({ name }) => !state.failedKeys.has(buildCloudSyncKey(label, name)))
                .map(({ name, tag, content }) => toPayload(zone, name, tag, content));
            const accepted = payloads.filter(({ encryptedFields }) => utf8ToBytes(encryptedFields.doc).length <= SYNC_RECORD_MAX_BYTES);
            const acceptedNames = new Set(accepted.map(({ recordName }) => recordName));

            yield* reject(
                label,
                payloads.map(({ recordName }) => recordName).filter(name => !acceptedNames.has(name))
            );

            if (isNotEmptyArray(accepted)) {
                yield* transport.addPendingSaves(state.scopeOf(label), accepted);
                uploads.filter(({ name }) => acceptedNames.has(name)).forEach(({ name, row }) => sent.set(name, row));
            }
        });

        const sendCopies = (uploads: readonly SyncStoredCopyInterface[]) =>
            send(
                HOUSEHOLD_SYNC_ZONE,
                state.sentCopies,
                uploads.map(row => ({
                    name: toWireName(row.name),
                    tag: row.tag,
                    content: { recordType: row.recordType, copy: row.copy },
                    row
                }))
            );

        const sendDocs = (uploads: readonly SyncStoredDocInterface[]) => {
            state.invalidateRead(ICloudSyncScope.PRIVATE);

            return send(
                PERSONAL_SYNC_ZONE,
                state.sentDocs,
                uploads.map(row => ({ name: row.syncId, tag: row.tag, content: { recordType: row.recordType, doc: row.doc }, row }))
            );
        };

        const uploadDocs = Effect.fnUntraced(function* () {
            const unreadable = yield* ownRecordService.absorb();

            yield* reject(PERSONAL_SYNC_ZONE, unreadable);

            const findUploads = Effect.suspend(() =>
                ownRecordService.findUploads(
                    Math.min(uploadBatchSize, uploadWindowSize - state.sentDocs.size),
                    listFailed(PERSONAL_SYNC_ZONE),
                    [...state.sentDocs.keys()]
                )
            );
            let uploads = yield* findUploads;

            while (isNotEmptyArray(uploads)) {
                yield* sendDocs(uploads);
                uploads = state.sentDocs.size < uploadWindowSize ? yield* findUploads : [];
            }
        });

        const isMembershipKnown = Effect.fnUntraced(function* () {
            const person = (yield* familyCopyService.findPerson) ?? '';
            const name = familyCopyService.memberNameOf(person);
            const stored = (yield* docRepository.findCopies([name])).at(0);
            const record = yield* findMember(person);
            const records = listDocRecords([record].filter(isDefined), HOUSEHOLD_SYNC_ZONE);

            if (yield* isUpdateRequired(records)) {
                return false;
            }

            const [current] = yield* decodeCopies(records);
            const isKnown = isDefined(current) && Equal.equals(current.copy, stored?.copy);

            if (isDefined(current) && !isKnown) {
                yield* receiveCopies([current], []);
            } else if (!isDefined(record) && isDefined(stored)) {
                yield* familyCopyService.receive([], [name]);
            } else if (!isDefined(record)) {
                yield* sendCopies([{ name, recordType: memberType, copy: { value: null, member: generateSyncId() }, tag: null }]);
            }

            return isKnown;
        });

        const isSharingKnown = Effect.fnUntraced(function* () {
            const record = yield* findRecord(ICloudSyncScope.PRIVATE, state.zones.get(PERSONAL_SYNC_ZONE)?.zoneName ?? '', SYNC_SHARING_ID);
            const records = listDocRecords([record].filter(isDefined), PERSONAL_SYNC_ZONE);

            if (yield* isUpdateRequired(records)) {
                return false;
            }

            const current = (yield* decodeDocs(records)).at(0);
            const stored = (yield* docRepository.findDocs(SyncDocStoreEnum.OWN, [SYNC_SHARING_ID])).at(0);
            const isKnown = isDefined(record) === isDefined(current) && Equal.equals(current?.doc, stored?.doc);

            if (isDefined(current) && !isKnown) {
                yield* receiveDocs([current]);
            }

            return isKnown;
        });

        const findCopyUploads = Effect.fnUntraced(function* () {
            const isEverythingSent = isEmptyArray(listFailed(PERSONAL_SYNC_ZONE));
            const refused = new Set(listFailed(HOUSEHOLD_SYNC_ZONE).map(toCopyName));

            return yield* familyCopyService.findUploads(
                uploadBatchSize,
                ({ name, copy }) => !refused.has(name) && (isEverythingSent || !isDefined(copy.value))
            );
        });

        const uploadCopies = Effect.fnUntraced(function* () {
            if (!state.zones.has(HOUSEHOLD_SYNC_ZONE)) {
                return false;
            }

            const { isMember } = yield* familyCopyService.findSharing();
            const uploads = isMember ? yield* findCopyUploads() : [];

            if (isMember && isEmptyArray(uploads)) {
                return false;
            }

            const isFetched = () => [ICloudSyncScope.PRIVATE, state.scopeOf(HOUSEHOLD_SYNC_ZONE)].every(state.isFetched);

            if (isFetched() && (yield* isMembershipKnown()) && (yield* isSharingKnown()) && isFetched()) {
                yield* sendCopies(uploads);
            }

            return !state.isReadStarted(ICloudSyncScope.PRIVATE);
        });

        const settleCopies = Effect.fnUntraced(function* (copies: readonly SyncStoredCopyInterface[]) {
            const members = copies.filter(({ recordType }) => recordType === memberType);

            if (isNotEmptyArray(copies)) {
                state.invalidateRead(ICloudSyncScope.PRIVATE);
            }

            yield* familyCopyService.acknowledge(copies.filter(copy => !members.includes(copy)));

            if (isNotEmptyArray(members)) {
                yield* receiveCopies(members, []);
            }
        });

        const forgetMissing = Effect.fnUntraced(function* (missing: readonly ICloudRecordId[], deleted: readonly ICloudRecordId[]) {
            const listRecordNames = (records: readonly ICloudRecordId[], label: string) =>
                records.filter(record => state.labelOf(record) === label).map(({ recordName }) => recordName);
            const docs = yield* docRepository.findDocs(SyncDocStoreEnum.OWN, listRecordNames(missing, PERSONAL_SYNC_ZONE));
            const copyNames = listRecordNames([...missing, ...deleted], HOUSEHOLD_SYNC_ZONE).map(toCopyName);

            yield* ownRecordService.acknowledge(docs.map(doc => ({ ...doc, tag: null })));

            if (isNotEmptyArray(copyNames)) {
                yield* receiveCopies([], copyNames);
            }
        });

        const deleteCopiesOf = Effect.fnUntraced(function* (people: readonly string[]) {
            const stored = yield* docRepository.findCopyNames;
            const names = [...people.map(familyCopyService.memberNameOf), ...stored, ...[...state.sentCopies.keys()].map(toCopyName)];
            const removed = [...new Set(names)].filter(name => people.some(person => name.startsWith(`${person}/`)));

            yield* transport.addPendingDeletes(state.scopeOf(HOUSEHOLD_SYNC_ZONE), removed.map(toRecordId));
            removed.forEach(name => state.sentCopies.delete(toWireName(name)));
        });

        const removePerson = Effect.fn('CloudSyncOwnService.removePerson')(function* (person: string) {
            yield* deleteCopiesOf([person]);
            yield* transport.syncNow({ scope: state.scopeOf(HOUSEHOLD_SYNC_ZONE) });

            const member = yield* findMember(person);

            if (isNotEmptyArray(listDocRecords([member].filter(isDefined), HOUSEHOLD_SYNC_ZONE))) {
                return yield* CloudSyncTransportError.make({ code: ICloudErrorCode.UNKNOWN, message: 'membership is still in iCloud' });
            }
        });

        return {
            receive,
            findRecord,
            deleteCopiesOf,
            removePerson,
            removeMe: Effect.flatMap(familyCopyService.findPerson, person => (isDefined(person) ? removePerson(person) : Effect.void)),
            drain: Effect.fn('CloudSyncOwnService.drain')(function* () {
                const { isEngineRunning } = yield* Ref.get(state.session);

                if (!isEngineRunning || !state.isOwnZoneReady() || isBusy(PERSONAL_SYNC_ZONE, state.sentDocs)) {
                    return false;
                }

                yield* uploadDocs();

                return state.sentDocs.size === 0 && !isBusy(HOUSEHOLD_SYNC_ZONE, state.sentCopies) && (yield* uploadCopies());
            }),
            settle: Effect.fn('CloudSyncOwnService.settle')(function* (event: ICloudSentChangesEvent) {
                const answers = event.failedSaves.filter(
                    failure =>
                        !failure.isRetried && failure.recordType === CLOUD_SYNC_RECORDS.docRecordType && isDefined(state.labelOf(failure))
                );
                const late = new Set<ICloudRecordId>(
                    [...event.savedRecords, ...answers].filter(record =>
                        state.lateKeys.delete(buildCloudSyncKey(state.labelOf(record) ?? '', record.recordName))
                    )
                );
                const failures = answers.filter(failure => !late.has(failure));
                const take = <T extends { readonly tag: string | null }>(label: string, sent: Map<string, T>) => {
                    const saved = event.savedRecords.flatMap(record => {
                        const row = state.labelOf(record) === label ? sent.get(record.recordName) : void 0;

                        return isDefined(row) && !late.has(record) ? [{ ...row, tag: record.systemFields }] : [];
                    });

                    [...event.savedRecords, ...answers]
                        .filter(record => state.labelOf(record) === label)
                        .forEach(({ recordName }) => sent.delete(recordName));

                    return saved;
                };

                yield* ownRecordService.acknowledge(take(PERSONAL_SYNC_ZONE, state.sentDocs));
                yield* settleCopies(take(HOUSEHOLD_SYNC_ZONE, state.sentCopies));
                yield* forgetMissing(
                    failures.filter(({ code }) => code === ICloudErrorCode.UNKNOWN_ITEM),
                    [...event.deletedRecords, ...event.failedDeletes.filter(({ code }) => code === ICloudErrorCode.UNKNOWN_ITEM)]
                );

                const isBatchOnly = failures.every(({ code }) => code === ICloudErrorCode.BATCH_REQUEST_FAILED);
                const rejected = failures.filter(
                    ({ code, serverRecord }) =>
                        code !== ICloudErrorCode.UNKNOWN_ITEM &&
                        !isDefined(serverRecord) &&
                        (isBatchOnly || code !== ICloudErrorCode.BATCH_REQUEST_FAILED)
                );

                for (const { code, ...record } of rejected) {
                    const key = buildCloudSyncKey(state.labelOf(record) ?? '', record.recordName);

                    state.failedKeys.add(key);

                    if (code === ICloudErrorCode.QUOTA_EXCEEDED) {
                        state.quotaKeys.add(key);
                    }

                    yield* state.patch(
                        code === ICloudErrorCode.QUOTA_EXCEEDED
                            ? { isQuotaExceeded: true }
                            : state.failurePatch(CloudSyncStageEnum.SEND, code)
                    );
                }

                return yield* receive(failures.map(({ serverRecord }) => serverRecord).filter(isDefined), []);
            }),
            readSwitch: Effect.fn('CloudSyncOwnService.readSwitch')(function* () {
                const record = yield* findRecord(
                    ICloudSyncScope.PRIVATE,
                    CLOUD_SYNC_RECORDS.switchZoneName,
                    CLOUD_SYNC_RECORDS.switchRecordName
                );

                if (!isDefined(record)) {
                    return null;
                }

                const content = yield* Schema.decodeUnknownEffect(SwitchSchema)(record.encryptedFields['doc']).pipe(
                    Effect.mapError(({ message }) => CloudSyncTransportError.make({ code: ICloudErrorCode.UNKNOWN, message }))
                );

                return { ...content, tag: record.systemFields } satisfies CloudSyncSwitchRecordInterface;
            }),
            saveSwitch: Effect.fn('CloudSyncOwnService.saveSwitch')(function* ({ tag, ...content }: CloudSyncSwitchRecordInterface) {
                const zone = { zoneName: CLOUD_SYNC_RECORDS.switchZoneName, ownerName: ICLOUD_DEFAULT_OWNER_NAME };

                yield* transport.ensureZone(ICloudSyncScope.PRIVATE, zone.zoneName);
                yield* transport.addPendingSaves(ICloudSyncScope.PRIVATE, [
                    toPayload(zone, CLOUD_SYNC_RECORDS.switchRecordName, tag, content)
                ]);
            }),
            findDocNames: (zoneName: string) =>
                transport.fetchZoneInventory(ICloudSyncScope.PRIVATE, zoneName).pipe(
                    Effect.map(records =>
                        records
                            .filter(({ recordType }) => recordType === CLOUD_SYNC_RECORDS.docRecordType)
                            .map(({ recordName }) => recordName)
                    ),
                    Effect.catchIf(isZoneGone, () => Effect.succeed(null))
                ),
            readDownload: Effect.fn('CloudSyncOwnService.readDownload')(function* (records: readonly ICloudFetchedRecord[]) {
                return (yield* isUpdateRequired(records)) ? [] : yield* decodeDocs(records);
            })
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncOwnService, CloudSyncOwnService.make).pipe(
        Layer.provide([cloudSyncDomainLayer, SyncDocRepository.layer, CloudSyncSessionState.layer])
    );
}
