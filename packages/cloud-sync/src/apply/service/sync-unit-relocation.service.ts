import { SyncRecordRepository, SyncRecordTypeEnum } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_ADD_ONLY_CHILD_TABLES } from '../constant/sync-add-only-child-tables.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { getSyncColumnName } from '../utils/get-sync-column-name.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';

import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';

export class SyncUnitRelocationService extends Context.Service<SyncUnitRelocationService>()(
    '@budgie/cloud-sync/SyncUnitRelocationService',
    {
        make: Effect.gen(function* () {
            const repository = yield* SyncApplyRepository;
            const recordRepository = yield* SyncRecordRepository;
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
                        const entryAccountIds = yield* repository.findEntryAccountIds(standalone.localRowId);

                        accountIds.push(...entryAccountIds);
                        yield* repository.deleteRow('transactions', standalone.localRowId);
                    }
                }

                return accountIds;
            });

            return {
                rezoneMovedRow,
                absorbStandaloneLegs,
                redirect: Effect.fn('SyncUnitRelocationService.redirect')(function* (unit: SyncApplyUnitInterface) {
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

                    const movedParent = isNotEmptyString(movedTo)
                        ? yield* repository.findRow(parentTable, movedTo, decoded.recordName)
                        : null;

                    if (!isNotEmptyString(movedTo) || !isDefined(movedParent)) {
                        return unit;
                    }

                    const redirected = yield* redirectToZone(source, movedTo);

                    return {
                        ...unit,
                        incoming: [redirected],
                        sources: [redirected],
                        decoded: redirected.decoded
                    } satisfies SyncApplyUnitInterface;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(SyncUnitRelocationService, SyncUnitRelocationService.make).pipe(
        Layer.provide([SyncApplyRepository.layer, SyncRecordRepository.layer])
    );
}
