import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SyncOutboxOperationEnum,
    SyncRecordRepository,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { SYNC_LABEL_RECORD_TYPES } from '../../mapping/constant/sync-label-record-types.constant';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { readChangedColumns } from '../../outbox/utils/read-changed-columns.util';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncAccountOwnershipRepository } from '../repository/sync-account-ownership.repository';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { toStoredSyncApplyItem } from '../utils/to-stored-sync-apply-item.util';

import { SyncEntryApplyService } from './sync-entry-apply.service';

import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';

export class SyncZoneMoveService extends Context.Service<SyncZoneMoveService>()('@budgie/cloud-sync/SyncZoneMoveService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const recordRepository = yield* SyncRecordRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const entryApplyService = yield* SyncEntryApplyService;
        const ownershipRepository = yield* SyncAccountOwnershipRepository;
        const jsonRecord = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.fromJsonString);

        const mergeParentColumn = 'consolidation_parent_transaction_id';
        const mergeParentProperty = 'consolidationParentTransactionId';
        const accountColumns = ['from_account_id', 'to_account_id'];

        const redirectToZone = Effect.fnUntraced(function* (item: SyncApplyItemInterface, zone: string) {
            const envelope = Option.getOrElse(Schema.decodeOption(jsonRecord)(item.envelopeJson), () => ({}));
            const envelopeJson = yield* stringifySyncJson({ ...envelope, zone });

            return {
                ...item,
                decoded: { ...item.decoded, zone, rows: item.decoded.rows.map(row => ({ ...row, syncZone: zone })) },
                envelopeJson
            } satisfies SyncApplyItemInterface;
        });

        const findAccounts = ({ rows }: SyncApplyUnitInterface['decoded']) =>
            rows.flatMap(({ references }) => references.filter(({ tableName }) => tableName === 'accounts').map(({ key }) => key));

        const moveQueuedEdit = Effect.fnUntraced(function* (
            unit: SyncApplyUnitInterface,
            movedFrom: string,
            base: Pick<SyncApplyItemInterface, 'decoded'> | null,
            sourceLocalId: number
        ) {
            const { recordType, recordName: syncId, zone: syncZone } = unit.decoded;
            const queued = yield* repository.findOutbox(movedFrom, syncId);

            if (queued?.operation !== SyncOutboxOperationEnum.SAVE) {
                return;
            }

            yield* repository.removeOutbox(movedFrom, syncId);

            if (!isDefined(base)) {
                return;
            }

            const [before, after] = [base, unit].map(
                item => new Map(item.decoded.rows[0].references.map(({ column, key }) => [column, key]))
            );
            const isReferenceChanged = (property: string) => before.get(property) !== after.get(property);
            const editedColumns = readChangedColumns(queued.changedColumns);
            const isMergedElsewhere = after.has(mergeParentProperty) && isReferenceChanged(mergeParentProperty);
            const isAccountEdited = accountColumns.some(column => editedColumns.includes(column));
            const isMoneyOvertaken = ['fromAccountId', 'toAccountId'].some(isReferenceChanged) || (isMergedElsewhere && isAccountEdited);
            const isEntryEdit =
                !isAccountEdited &&
                !editedColumns.some(column => [mergeParentColumn, 'type', 'exchange_rate'].includes(column)) &&
                !isDefined(unit.decoded.rows[0].values['deletedAt']) &&
                ['type', 'exchangeRate'].every(
                    property => base.decoded.rows[0].values[property] === unit.decoded.rows[0].values[property]
                ) &&
                base.decoded.rows.some(row => row.tableName === 'transaction_entries');
            const keepEntries =
                isMoneyOvertaken &&
                recordType === SyncRecordTypeEnum.TRANSACTION &&
                editedColumns.includes('transaction_entries') &&
                (isEntryEdit || (!isMergedElsewhere && (yield* entryApplyService.canKeepAccountMove(unit.decoded, sourceLocalId))));
            const isKeptPrivate =
                recordType === SyncRecordTypeEnum.RULE &&
                syncZone === HOUSEHOLD_SYNC_ZONE &&
                (yield* ownershipRepository.hasPrivateDestination(sourceLocalId, findAccounts(unit.decoded)));

            yield* outboxRepository.enqueue({
                recordType,
                syncZone,
                syncId,
                operation: queued.operation,
                changedColumns: yield* stringifySyncJson(
                    editedColumns.filter(
                        column =>
                            !column.startsWith(SYNC_MOVED_FROM_MARKER_PREFIX) &&
                            !(isMergedElsewhere && column === mergeParentColumn) &&
                            !(isKeptPrivate && column === 'rule_actions') &&
                            (!isMoneyOvertaken ||
                                ['title', 'comment'].includes(column) ||
                                (keepEntries && column === 'transaction_entries'))
                    )
                )
            });
        });

        const isSomeoneElses = Effect.fnUntraced(function* (
            unit: SyncApplyUnitInterface,
            sourceLocalId: number,
            stored: SyncApplyItemInterface | null
        ) {
            const isIncomingShared = unit.decoded.zone === HOUSEHOLD_SYNC_ZONE;
            const shared = isIncomingShared ? unit.sources.find(({ decoded }) => decoded.recordName === unit.decoded.recordName) : stored;
            const incomingAccounts = findAccounts(unit.decoded);
            const localAccounts =
                unit.decoded.recordType === SyncRecordTypeEnum.TRANSACTION
                    ? yield* ownershipRepository.findAccountsOf(sourceLocalId)
                    : incomingAccounts;
            const storedAccounts = isDefined(stored) ? findAccounts(stored.decoded) : localAccounts;
            const [sharedAccounts, personalAccounts] = isIncomingShared
                ? [incomingAccounts, storedAccounts]
                : [storedAccounts, incomingAccounts];
            const isEachAccountChecked = isIncomingShared || unit.movedFrom !== HOUSEHOLD_SYNC_ZONE;

            return yield* ownershipRepository.isSomeoneElses(
                shared?.envelopeJson ?? '{}',
                sharedAccounts,
                personalAccounts,
                isEachAccountChecked
            );
        });

        const rezoneMovedRow = Effect.fn('SyncZoneMoveService.rezoneMovedRow')(function* (unit: SyncApplyUnitInterface) {
            const { decoded } = unit;
            const otherZone = decoded.zone === PERSONAL_SYNC_ZONE ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE;
            const movedFrom = unit.movedFrom ?? otherZone;

            if (SYNC_LABEL_RECORD_TYPES.includes(decoded.recordType)) {
                return false;
            }

            const parentTable = SYNC_RECORD_DEFINITIONS[decoded.recordType].parent.tableName;
            const existing = yield* repository.findRow(parentTable, decoded.zone, decoded.recordName);
            const source = isDefined(existing) ? null : yield* repository.findRow(parentTable, movedFrom, decoded.recordName);

            if (!isDefined(source)) {
                return false;
            }

            const stored = yield* recordRepository.find(movedFrom, decoded.recordName);

            const storedItem = yield* toStoredSyncApplyItem(stored?.payload ?? '', null).pipe(Effect.orElseSucceed(() => null));
            const isRule = decoded.recordType === SyncRecordTypeEnum.RULE;

            if (!isRule && (yield* isSomeoneElses(unit, source.localRowId, storedItem))) {
                return false;
            }

            if (isDefined(stored?.payload) && !isNotEmptyString(readStoredMovedTo(stored.payload))) {
                const { recordType, payload, schemaVersion } = stored;

                yield* recordRepository.upsert({
                    syncZone: decoded.zone,
                    syncId: decoded.recordName,
                    recordType,
                    systemFields: null,
                    payload,
                    schemaVersion
                });
            }

            yield* moveQueuedEdit(unit, movedFrom, isDefined(stored?.payload) ? (storedItem ?? unit) : null, source.localRowId);

            if (
                [SyncRecordTypeEnum.TRANSACTION, SyncRecordTypeEnum.BANK_INTEGRATION].includes(decoded.recordType) &&
                !isNotEmptyString(unit.movedFrom) &&
                isDefined(decoded.rows[0].values['deletedAt'])
            ) {
                yield* outboxRepository.enqueue({
                    recordType: decoded.recordType,
                    syncZone: movedFrom,
                    syncId: decoded.recordName,
                    operation: SyncOutboxOperationEnum.DELETE,
                    changedColumns: '[]'
                });
            }

            yield* repository.updateRow(parentTable, source.localRowId, { sync_zone: decoded.zone });

            for (const tableName of new Set(
                SYNC_RECORD_DEFINITIONS[decoded.recordType].children.map(child => child.descriptor.tableName)
            )) {
                const descriptor = SYNC_TABLE_DESCRIPTORS[tableName];
                const incomingZones = new Map(
                    decoded.rows.filter(row => row.tableName === tableName).map(row => [row.syncId, row.syncZone])
                );
                const localRows = yield* repository.findChildren(
                    tableName,
                    getSyncColumnName(descriptor, descriptor.parentLink?.property ?? ''),
                    source.localRowId
                );

                for (const localRow of localRows.filter(
                    candidate => tableName !== 'transaction_entries' || incomingZones.has(String(candidate['sync_id']))
                )) {
                    yield* repository.updateRow(tableName, localRow.localRowId, {
                        sync_zone: incomingZones.get(String(localRow['sync_id'])) ?? decoded.zone
                    });
                }
            }

            return true;
        });

        const redirectMovedUnit = Effect.fn('SyncZoneMoveService.redirectMovedUnit')(function* (unit: SyncApplyUnitInterface) {
            const [source] = unit.sources;
            const { decoded } = unit;

            if (
                isNotEmptyString(unit.movedTo) ||
                isNotEmptyString(unit.movedFrom) ||
                unit.sources.length !== 1 ||
                decoded.recordType === SyncRecordTypeEnum.TRANSACTION ||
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

        const findUnseenShare = Effect.fn('SyncZoneMoveService.findUnseenShare')(function* (
            { decoded }: SyncApplyUnitInterface,
            isFetching: boolean
        ) {
            const { recordType, recordName, zone } = decoded;

            if (recordType !== SyncRecordTypeEnum.TRANSACTION || zone !== HOUSEHOLD_SYNC_ZONE) {
                return null;
            }

            const personal = yield* repository.findRow('transactions', PERSONAL_SYNC_ZONE, recordName);

            const unseen = yield* ownershipRepository.findUnseenShare(findAccounts(decoded));
            const queuedAccount =
                !isDefined(unseen) && isFetching && isDefined(personal) && entryApplyService.isSharedTransfer(decoded)
                    ? yield* ownershipRepository.findQueuedPersonalAccount(personal.localRowId)
                    : null;
            const key = unseen?.syncId ?? queuedAccount;
            const isAwaited = !isDefined(personal) || unseen?.isUnshared === 1 || isDefined(queuedAccount);

            return isDefined(key) && (isFetching || !isAwaited)
                ? { column: '', tableName: 'accounts', kind: SyncReferenceKindEnum.SYNC_ID, key, isAwaited }
                : null;
        });

        return { findUnseenShare, redirectMovedUnit, rezoneMovedRow };
    })
}) {
    static readonly layer = Layer.effect(SyncZoneMoveService, SyncZoneMoveService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncEntryApplyService.layer,
            SyncAccountOwnershipRepository.layer,
            SyncOutboxRepository.layer,
            SyncRecordRepository.layer
        ])
    );
}
