import {
    HOUSEHOLD_SYNC_ZONE,
    InstrumentRepository,
    PERSONAL_SYNC_ZONE,
    SyncRecordRepository,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { isDefined, isNotEmptyArray, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { HouseholdShareRepository } from '../../share/repository/household-share.repository';
import { HouseholdZoneMoveService } from '../../share/service/household-zone-move.service';
import { SYNC_BANK_FIELDS, SYNC_OPERATION_FIELDS } from '../constant/sync-bank-fields.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncAccountOwnershipRepository } from '../repository/sync-account-ownership.repository';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../repository/sync-leaving-account.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { findOwnEntries } from '../utils/find-own-entries.util';
import { isMovedEntry } from '../utils/is-moved-entry.util';
import { isSameEntryContent } from '../utils/is-same-entry-content.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { toLocalCells } from '../utils/to-local-cells.util';
import { toStoredSyncApplyItem } from '../utils/to-stored-sync-apply-item.util';

import { SyncChildApplyService } from './sync-child-apply.service';

import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { ChildSyncContextInterface } from '../interface/child-sync-context.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncCellType } from '../type/sync-cell.type';

export class SyncEntryEditService extends Context.Service<SyncEntryEditService>()('@budgie/cloud-sync/SyncEntryEditService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const zoneMove = yield* HouseholdZoneMoveService;
        const labels = yield* HouseholdShareRepository;
        const instruments = yield* InstrumentRepository;
        const ownershipRepository = yield* SyncAccountOwnershipRepository;
        const mergeRepository = yield* SyncMergeRepository;
        const leaving = yield* SyncLeavingAccountRepository;
        const recordRepository = yield* SyncRecordRepository;
        const childApplyService = yield* SyncChildApplyService;
        const descriptor = SYNC_TABLE_DESCRIPTORS['transaction_entries'];

        const toEntryCells = Effect.fn('SyncEntryEditService.toEntryCells')((rows: readonly SyncRowInterface[]) =>
            Effect.forEach(rows, row =>
                Effect.map(childApplyService.toBaseCells(descriptor, row, new Map()), (cells): Record<string, SyncCellType> => ({
                    ...cells,
                    syncId: row.syncId
                }))
            )
        );

        const isUnsent = Effect.fn('SyncEntryEditService.isUnsent')(function* (
            localRows: readonly SyncLocalRowInterface[],
            { isGated, baseEntries }: Pick<ChildSyncContextInterface, 'isGated' | 'baseEntries'>
        ) {
            const local = localRows.map(row => toLocalCells(descriptor, row));

            const base = isDefined(baseEntries) ? yield* toEntryCells(baseEntries) : null;

            return isGated && !(isDefined(base) && isSameEntryContent(local, base));
        });

        const editStore = 'MOVED_ENTRIES';
        const entryCells = Schema.Record(Schema.String, Schema.NullOr(Schema.Union([Schema.String, Schema.Finite])));
        const heldEdit = Schema.fromJsonString(
            Schema.Struct({
                destination: Schema.String,
                accounts: Schema.Array(Schema.String),
                externalId: Schema.NullOr(Schema.String),
                isAccountDeleted: Schema.Boolean,
                instrumentId: Schema.Finite,
                type: Schema.String,
                exchangeRate: Schema.NullOr(Schema.Finite),
                base: Schema.Array(entryCells),
                local: Schema.Array(entryCells)
            })
        );

        const categoryInZone = Effect.fnUntraced(function* (
            entry: SyncEntrySetInputInterface['local'][number],
            zone: string,
            canCopy: boolean = false
        ) {
            const id = entry['categoryId'];

            if (!isNumber(id)) {
                return null;
            }

            const source = yield* leaving.findLiveCategory(id);

            if (!isDefined(source) || ('category' in entry && entry['category'] !== source.syncId)) {
                return null;
            }

            if (source.syncZone === zone) {
                return source;
            }

            const copyId = yield* labels.findSameLabelId('categories', zone, id);

            if (isDefined(copyId)) {
                const copy = yield* leaving.findLiveCategory(copyId);

                return copy?.syncZone === zone ? copy : null;
            }

            if (!canCopy || ![PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].includes(source.syncZone)) {
                return null;
            }

            const seen = new Set([id]);
            let { parentId } = source;

            while (isDefined(parentId)) {
                const parent = yield* leaving.findLiveCategory(parentId);

                if (parent?.syncZone !== source.syncZone || seen.has(parentId)) {
                    return null;
                }

                const existing = yield* labels.findSameLabelId('categories', zone, parentId);

                if (isDefined(existing)) {
                    return (yield* leaving.findLiveCategory(existing))?.syncZone === zone ? source : null;
                }

                seen.add(parentId);
                ({ parentId } = parent);
            }

            return source;
        });

        const hasEdit = (base: SyncEntrySetInputInterface['local'], local: SyncEntrySetInputInterface['local']) =>
            isNotEmptyArray(local) &&
            !isSameEntryContent(local, base, property => ['amount', 'categoryId', 'categorySource'].includes(property));

        const matchesBase = Effect.fnUntraced(function* (
            original: SyncEntrySetInputInterface['local'][number],
            target: SyncEntrySetInputInterface['server'][number],
            zone: string,
            externalId: unknown
        ) {
            const { accountId } = target;

            if (
                !isNumber(accountId) ||
                !(yield* repository.isAccountInZone(accountId, zone)) ||
                (zone === HOUSEHOLD_SYNC_ZONE && !(yield* ownershipRepository.isOwnShared(accountId)))
            ) {
                return false;
            }

            const category = yield* categoryInZone(original, zone);

            return (
                (!isNumber(original['categoryId']) || isDefined(category)) &&
                isMovedEntry({ ...original, categoryId: category?.id ?? null }, target, externalId, false)
            );
        });

        const moveColumns = (
            entry: SyncEntrySetInputInterface['local'][number],
            target: SyncEntrySetInputInterface['server'][number],
            zone: string,
            categoryId: number | null
        ) => {
            const bank = entry['syncId'] === target['syncId'] ? target : null;
            const keepOperation =
                isNumber(entry['operationAmount']) &&
                isNumber(entry['operationInstrumentId']) &&
                entry['operationInstrumentId'] === bank?.['operationInstrumentId'] &&
                entry['operationAmount'] === bank['operationAmount'];
            const quote = ['quotedInstrumentId', 'quotedAmount', 'quotedUnitPrice'].every(
                field => (entry[field] ?? null) === (bank?.[field] ?? null)
            )
                ? bank
                : null;

            return {
                sync_zone: zone,
                account_id: target['accountId'],
                category_id: categoryId,
                exchange_rate: target['exchangeRate'],
                external_id: bank?.['externalId'] ?? null,
                provider_balance: bank?.['providerBalance'] ?? null,
                to_iban: bank?.['toIban'] ?? null,
                mcc_category_id: bank?.['mccCategoryId'] ?? null,
                operation_instrument_id: keepOperation ? bank['operationInstrumentId'] : null,
                operation_amount: keepOperation ? bank['operationAmount'] : null,
                quoted_instrument_id: quote?.['quotedInstrumentId'] ?? null,
                quoted_amount: quote?.['quotedAmount'] ?? null,
                quoted_unit_price: quote?.['quotedUnitPrice'] ?? null
            };
        };

        const isQuickBankReset = (
            original: SyncEntrySetInputInterface['local'][number],
            entry: SyncEntrySetInputInterface['local'][number],
            externalId: string | null
        ) =>
            entry['exchangeRate'] === 1 &&
            isNotEmptyString(externalId) &&
            original['externalId'] === externalId &&
            original['type'] !== TransactionEntryTypeEnum.FEE &&
            isDefined(original['operationInstrumentId']) === isDefined(original['operationAmount']) &&
            ['externalId', 'toIban', 'providerBalance'].every(field => !isDefined(entry[field])) &&
            (!isDefined(entry['mccCategoryId']) || entry['mccCategoryId'] === original['mccCategoryId']) &&
            (SYNC_OPERATION_FIELDS.every(field => !isDefined(entry[field])) ||
                (entry['amount'] === original['amount'] &&
                    SYNC_OPERATION_FIELDS.every(field => isNumber(entry[field]) && entry[field] === original[field])));

        const matchMove = Effect.fnUntraced(function* (
            {
                base,
                local,
                externalId,
                isFromPersonal
            }: Pick<typeof heldEdit.Type, 'base' | 'local' | 'externalId'> & {
                readonly isFromPersonal: boolean;
            },
            server: SyncEntrySetInputInterface['server'],
            rows: readonly SyncRowInterface[]
        ) {
            const positions = new Map(server.map(({ syncId }, index) => [syncId, index]));

            if (!hasEdit(base, local) || base.length !== server.length || positions.size !== base.length) {
                return null;
            }

            const destinations = new Map<number, string>();

            for (const original of base) {
                const index = positions.get(original['syncId']);
                const previous = original['accountId'];

                if (!isDefined(index) || !isNumber(previous)) {
                    return null;
                }

                const target = server[index];
                const destination = `${rows[index].syncZone}|${String(target['accountId'])}`;

                if (
                    !(yield* matchesBase(original, target, rows[index].syncZone, externalId)) ||
                    (destinations.has(previous) && destinations.get(previous) !== destination) ||
                    !local.some(entry => entry['type'] === original['type'] && entry['accountId'] === previous)
                ) {
                    return null;
                }

                destinations.set(previous, destination);
            }

            const targets = [];

            for (const entry of local) {
                const sameSide = (row: SyncEntrySetInputInterface['local'][number]) =>
                    ['accountId', 'kind', 'type'].every(property => row[property] === entry[property]) &&
                    (row['exchangeRate'] === entry['exchangeRate'] || isQuickBankReset(row, entry, externalId));
                const original = base.find(row => row['syncId'] === entry['syncId']) ?? base.find(sameSide);
                const target = isDefined(original) && sameSide(original) ? positions.get(original['syncId']) : null;

                if (isDefined(entry['deletedAt']) || !isDefined(target)) {
                    return null;
                }

                const zone = rows[target].syncZone;
                const canCopy = zone === PERSONAL_SYNC_ZONE || (zone === HOUSEHOLD_SYNC_ZONE && isFromPersonal);
                const category = yield* categoryInZone(entry, zone, canCopy);

                if (isNumber(entry['categoryId']) && !isDefined(category)) {
                    return null;
                }

                targets.push({ entry, target: server[target], zone, category });
            }

            const memo = new Map<string, number>();

            return yield* Effect.forEach(
                targets,
                Effect.fnUntraced(function* ({ entry, target, zone, category }) {
                    const categoryId =
                        isDefined(category) && category.syncZone !== zone
                            ? yield* zoneMove.ensureCategory(category.id, zone, memo)
                            : (category?.id ?? null);

                    return moveColumns(entry, target, zone, categoryId);
                })
            );
        });

        const reconcileMove = Effect.fn('SyncEntryEditService.reconcileMove')(function* (
            { base, local, server }: Pick<SyncEntrySetInputInterface, 'base' | 'local' | 'server'>,
            localRows: readonly SyncLocalRowInterface[],
            serverRows: readonly SyncRowInterface[],
            context: ChildSyncContextInterface
        ) {
            const accountIds = [...(base ?? []), ...local, ...server].map(({ accountId }) => accountId).filter(isNumber);
            const isSameCurrency = yield* mergeRepository.hasSameInstrument([...new Set(accountIds)]);
            const isMoved =
                context.isGated &&
                isNotEmptyArray(base) &&
                server.some(({ accountId }) => !base.some(row => row['accountId'] === accountId));

            if (isMoved && isSameCurrency) {
                const externalId = [...context.baseRows.values()].find(row => row.tableName === 'transactions')?.values['externalId'];
                const edit = {
                    base,
                    local,
                    externalId: isNotEmptyString(externalId) ? externalId : null,
                    isFromPersonal: context.baseEntries?.every(row => row.syncZone === PERSONAL_SYNC_ZONE) === true
                };
                const targets = yield* matchMove(edit, server, serverRows);

                if (isDefined(targets)) {
                    for (const [index, columns] of targets.entries()) {
                        yield* repository.updateRow(descriptor.tableName, localRows[index].localRowId, columns);
                    }

                    return { isWritten: true, isSameCurrency, isPending: true };
                }
            }

            return {
                isWritten: false,
                isSameCurrency,
                isPending: context.isGated && !(isMoved && context.baseEntries?.[0]?.syncZone !== serverRows[0].syncZone)
            };
        });

        const accountKeys = (row: SyncRowInterface) =>
            row.references.filter(reference => reference.tableName === 'accounts').map(reference => reference.key);

        const holdEdits = Effect.fn('SyncEntryEditService.holdEdits')(function* (table: 'transactions' | 'accounts', localId: number) {
            const sources = yield* leaving.findEditedSources(table, localId);

            yield* Effect.forEach(
                sources,
                Effect.fnUntraced(function* ({ id, syncZone, syncId, instrumentId }) {
                    const source = yield* recordRepository.find(syncZone, syncId);
                    const stored = yield* toStoredSyncApplyItem(source?.payload ?? '', null).pipe(Effect.orElseSucceed(() => null));

                    if (!isDefined(stored) || isDefined(stored.decoded.linkId) || isNotEmptyString(stored.movedTo)) {
                        return;
                    }

                    const base = yield* toEntryCells(findOwnEntries(stored.decoded.rows));
                    const rows = yield* mergeRepository.findOwnedEntries(id);
                    const local: SyncEntrySetInputInterface['local'] = yield* Effect.forEach(
                        rows,
                        Effect.fnUntraced(function* (row) {
                            const cells = toLocalCells(descriptor, row);
                            const { categoryId, baseInstrumentId } = cells;
                            const category = isNumber(categoryId) ? yield* leaving.findLiveCategory(categoryId) : null;
                            const instrument = isNumber(baseInstrumentId) ? yield* instruments.findById(baseInstrumentId) : null;

                            return {
                                ...Struct.pick(cells, [
                                    'syncId',
                                    'accountId',
                                    'type',
                                    'kind',
                                    'amount',
                                    'sequence',
                                    'categoryId',
                                    'categorySource',
                                    'deletedAt',
                                    'exchangeRate',
                                    'baseAmount',
                                    'baseExchangeRate',
                                    ...SYNC_BANK_FIELDS,
                                    'quotedInstrumentId',
                                    'quotedAmount',
                                    'quotedUnitPrice'
                                ]),
                                category: category?.syncId ?? null,
                                baseCode: instrument?.code ?? null
                            };
                        })
                    );

                    if (!hasEdit(base, local)) {
                        return;
                    }

                    if (syncZone === HOUSEHOLD_SYNC_ZONE) {
                        const accountIds = new Set([...base, ...local].map(entry => entry['accountId']));
                        const ownership = yield* Effect.forEach(accountIds, accountId =>
                            isNumber(accountId) ? ownershipRepository.isOwnShared(accountId) : Effect.succeed(false)
                        );

                        if (ownership.includes(false)) {
                            return;
                        }
                    }

                    const { type, exchangeRate, externalId } = stored.decoded.rows[0].values;
                    const destination = syncZone === HOUSEHOLD_SYNC_ZONE ? PERSONAL_SYNC_ZONE : HOUSEHOLD_SYNC_ZONE;
                    const payload = yield* stringifySyncJson({
                        destination,
                        accounts: accountKeys(stored.decoded.rows[0]),
                        externalId: externalId ?? null,
                        isAccountDeleted: table === 'accounts',
                        instrumentId,
                        type,
                        exchangeRate: exchangeRate ?? null,
                        base: base.map(row => Object.fromEntries(Object.entries(row).filter(([, value]) => isDefined(value)))),
                        local
                    });

                    yield* recordRepository.upsert({ syncZone: editStore, syncId, recordType: editStore, payload });
                }),
                { discard: true }
            );
        });

        const canRestore = Effect.fnUntraced(function* (
            edit: typeof heldEdit.Type,
            { decoded, movedFrom }: SyncApplyUnitInterface,
            rows: readonly SyncRowInterface[],
            server: SyncEntrySetInputInterface['server']
        ) {
            const { type, exchangeRate, deletedAt, externalId } = decoded.rows[0].values;
            const otherZone = decoded.zone === PERSONAL_SYNC_ZONE ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE;
            const isDestination = edit.destination === decoded.zone;

            if (
                isDefined(deletedAt) ||
                type !== edit.type ||
                (exchangeRate ?? null) !== edit.exchangeRate ||
                (externalId ?? null) !== edit.externalId ||
                rows.some(row => row.syncZone !== decoded.zone)
            ) {
                return false;
            }

            if (!isDestination && !edit.isAccountDeleted) {
                return false;
            }

            if (!isDestination || movedFrom !== otherZone) {
                const accounts = new Set(accountKeys(decoded.rows[0]).filter(key => !edit.accounts.includes(key)));
                const isMoved = isNotEmptyArray(edit.accounts) && rows.some(row => accountKeys(row).some(key => accounts.has(key)));

                if (!isMoved || (isDestination && isDefined(movedFrom))) {
                    return false;
                }
            }

            const ids = [...new Set(server.map(row => row['accountId']).filter(isNumber))];

            return yield* leaving.matchesInstrument(ids, edit.instrumentId);
        });

        const restoreEdit = Effect.fn('SyncEntryEditService.restoreEdit')(function* (
            unit: SyncApplyUnitInterface,
            rows: readonly SyncRowInterface[],
            parentLocalId: number
        ) {
            const saved = yield* recordRepository.find(editStore, unit.decoded.recordName);

            if (!isDefined(saved?.payload)) {
                return false;
            }

            const edit = Option.getOrNull(Schema.decodeOption(heldEdit)(saved.payload));
            const server = yield* toEntryCells(rows);

            if (!isDefined(edit) || !(yield* canRestore(edit, unit, rows, server))) {
                return false;
            }

            const ids = edit.local.map(row => row['syncId']).filter(isNotEmptyString);
            const existing = yield* repository.findLocalIdsBySyncIds(descriptor.tableName, ids);

            if (new Set(ids).size !== edit.local.length || existing.some(row => row.syncZone === unit.decoded.zone)) {
                return false;
            }

            const entries = [];

            for (const { syncId, amount, sequence, categorySource, baseCode, baseAmount, baseExchangeRate, type, kind } of edit.local) {
                const instrument = isNotEmptyString(baseCode) ? yield* instruments.findByCode(baseCode) : null;

                if (isDefined(baseCode) && !isDefined(instrument)) {
                    return false;
                }

                entries.push({
                    transaction_id: parentLocalId,
                    sync_id: syncId,
                    amount,
                    sequence,
                    type,
                    kind,
                    category_source: categorySource,
                    base_instrument_id: instrument?.id ?? null,
                    base_amount: isDefined(instrument) ? baseAmount : null,
                    base_exchange_rate: isDefined(instrument) ? baseExchangeRate : null
                });
            }

            const targets = yield* matchMove({ ...edit, isFromPersonal: edit.destination === HOUSEHOLD_SYNC_ZONE }, server, rows);

            if (!isDefined(targets)) {
                return false;
            }

            for (const [index, entry] of entries.entries()) {
                yield* repository.insertRow(descriptor.tableName, { ...entry, ...targets[index] });
            }

            yield* mergeRepository.queueEntries(parentLocalId);
            yield* recordRepository.remove(editStore, unit.decoded.recordName);

            return true;
        });

        return {
            toEntryCells,
            isUnsent,
            reconcileMove,
            holdEdits,
            restoreEdit,
            expireEdits: (zones: readonly string[]) => leaving.expireEdits(editStore, zones)
        };
    })
}) {
    static readonly layer = Layer.effect(SyncEntryEditService, SyncEntryEditService.make).pipe(
        Layer.provide([
            HouseholdZoneMoveService.layer,
            HouseholdShareRepository.layer,
            InstrumentRepository.layer,
            SyncApplyRepository.layer,
            SyncAccountOwnershipRepository.layer,
            SyncLeavingAccountRepository.layer,
            SyncMergeRepository.layer,
            SyncRecordRepository.layer,
            SyncChildApplyService.layer
        ])
    );
}
