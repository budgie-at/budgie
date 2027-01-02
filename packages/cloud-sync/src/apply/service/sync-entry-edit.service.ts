import {
    CategorySourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentRepository,
    MOVED_ENTRIES_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncRecordRepository,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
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
import { getSyncRowKey } from '../utils/get-sync-row-key.util';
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
        const quoteFields = ['quotedInstrumentId', 'quotedAmount', 'quotedUnitPrice'] as const;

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

        const entryCells = Schema.Record(Schema.String, Schema.NullOr(Schema.Union([Schema.String, Schema.Finite])));
        const heldEdit = Schema.fromJsonString(
            Schema.Struct({
                destination: Schema.String,
                accounts: Schema.Array(Schema.String),
                externalId: Schema.NullOr(Schema.String),
                isAccountDeleted: Schema.Boolean,
                isPersonalOnly: Schema.optional(Schema.Boolean),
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

        const ownsSharedAccounts = Effect.fnUntraced(function* (entries: SyncEntrySetInputInterface['local']) {
            for (const id of new Set(entries.map(entry => entry['accountId']))) {
                if (!isNumber(id) || !(yield* ownershipRepository.isOwnShared(id))) {
                    return false;
                }
            }

            return true;
        });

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
            const quote = quoteFields.every(field => (entry[field] ?? null) === (bank?.[field] ?? null)) ? bank : null;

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
            edit: Pick<typeof heldEdit.Type, 'base' | 'local' | 'externalId'> & { readonly isFromPersonal: boolean },
            server: SyncEntrySetInputInterface['server'],
            rows: readonly Pick<SyncRowInterface, 'syncZone'>[]
        ) {
            const { base, local, externalId, isFromPersonal } = edit;
            const moves = new Map(server.map((target, index) => [target['syncId'], { target, zone: rows[index].syncZone }]));

            if (!hasEdit(base, local) || base.length !== server.length || moves.size !== base.length) {
                return null;
            }

            const destinations = new Map<number, string>();

            for (const original of base) {
                const move = moves.get(original['syncId']);
                const previous = original['accountId'];

                if (!isDefined(move) || !isNumber(previous)) {
                    return null;
                }

                const destination = `${move.zone}|${String(move.target['accountId'])}`;

                if (
                    !(yield* matchesBase(original, move.target, move.zone, externalId)) ||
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
                const move = isDefined(original) && sameSide(original) ? moves.get(original['syncId']) : null;

                if (isDefined(entry['deletedAt']) || !isDefined(move)) {
                    return null;
                }

                const { target, zone } = move;
                const canCopy = zone === PERSONAL_SYNC_ZONE || (zone === HOUSEHOLD_SYNC_ZONE && isFromPersonal);
                const category = yield* categoryInZone(entry, zone, canCopy);

                if (isNumber(entry['categoryId']) && !isDefined(category)) {
                    return null;
                }

                const isConfirmed =
                    target['categorySource'] === CategorySourceEnum.USER &&
                    ['syncId', 'categoryId', 'categorySource'].every(field => entry[field] === original?.[field]);

                targets.push({ entry, target, zone, category, isConfirmed });
            }

            const memo = new Map<string, number>();

            return yield* Effect.forEach(
                targets,
                Effect.fnUntraced(function* ({ entry, target, zone, category, isConfirmed }) {
                    const categoryId =
                        isDefined(category) && category.syncZone !== zone
                            ? yield* zoneMove.ensureCategory(category.id, zone, memo)
                            : (category?.id ?? null);

                    return {
                        ...moveColumns(entry, target, zone, categoryId),
                        category_source: isConfirmed ? CategorySourceEnum.USER : entry['categorySource']
                    };
                })
            );
        });

        const reconcileMove = Effect.fn('SyncEntryEditService.reconcileMove')(function* (
            { base, local, server, isSameIds }: Pick<SyncEntrySetInputInterface, 'base' | 'local' | 'server' | 'isSameIds'>,
            localRows: readonly SyncLocalRowInterface[],
            serverRows: readonly SyncRowInterface[],
            context: ChildSyncContextInterface
        ) {
            const isKnown = context.isGated && isNotEmptyArray(base);
            const isServerMove = isKnown && server.some(({ accountId }) => !base.some(row => row['accountId'] === accountId));
            const accountIds = [...(base ?? []), ...local, ...server].map(({ accountId }) => accountId).filter(isNumber);
            const isSameCurrency = yield* mergeRepository.hasSameInstrument([...new Set(accountIds)]);

            if (isServerMove) {
                const sources = base.map(row => row['accountId']).filter(id => !server.some(row => row['accountId'] === id));

                if (!sources.every(isNumber) || !(yield* ownershipRepository.ownsMoveSources(new Set(sources)))) {
                    const canMergeSingle = ({ syncId, syncZone }: SyncRowInterface) =>
                        isSameIds &&
                        isSameCurrency &&
                        [base, local, server].every(rows => rows.length === 1 && isNumber(rows[0]['accountId'])) &&
                        local[0]['accountId'] === base[0]['accountId'] &&
                        syncId === serverRows[0].syncId &&
                        syncZone === serverRows[0].syncZone;

                    return { isWritten: false, isSameCurrency, isPending: context.baseEntries?.some(canMergeSingle) === true };
                }
            }

            if (isKnown && isSameCurrency) {
                const parent = [...context.baseRows.values()].find(row => row.tableName === 'transactions');
                const externalId = parent?.values['externalId'];
                const canMoveSplit = (source: SyncRowInterface) =>
                    base.length === 1 &&
                    local.length === 1 &&
                    server.length > 1 &&
                    local[0]['accountId'] !== base[0]['accountId'] &&
                    !isDefined(local[0]['originalTransactionId']) &&
                    (source.values['type'] === TransactionTypeEnum.EXPENSE || source.values['type'] === TransactionTypeEnum.INCOME) &&
                    !isDefined(source.values['consolidationType']) &&
                    !source.references.some(reference => reference.column === 'consolidationParentTransactionId') &&
                    localRows[0]['sync_zone'] === source.syncZone &&
                    context.baseEntries?.[0]?.syncZone === source.syncZone &&
                    serverRows.every(row => row.syncZone === source.syncZone) &&
                    new Set(serverRows.map(row => row.syncId)).size === serverRows.length &&
                    findOwnEntries(serverRows).length === serverRows.length;
                const edit = {
                    base,
                    local: isServerMove ? local : server,
                    externalId: isNotEmptyString(externalId) ? externalId : null,
                    isFromPersonal: context.baseEntries?.every(row => row.syncZone === PERSONAL_SYNC_ZONE) === true
                };
                let targets = null;

                if (isServerMove) {
                    targets = yield* matchMove(edit, server, serverRows);
                } else if (isDefined(parent) && canMoveSplit(parent) && (edit.isFromPersonal || (yield* ownsSharedAccounts(base)))) {
                    targets = yield* matchMove(edit, local, [parent]);
                }

                if (isDefined(targets)) {
                    const splitId = ({ syncId, tableName }: SyncRowInterface) =>
                        syncId === local[0]['syncId'] ? localRows[0].localRowId : context.unitIds.get(getSyncRowKey(tableName, syncId));

                    if (!isServerMove) {
                        yield* childApplyService.syncRows(descriptor.tableName, serverRows, localRows, { ...context, isGated: false });
                    }

                    for (const [index, columns] of targets.entries()) {
                        const localId = isServerMove
                            ? localRows[index].localRowId
                            : yield* Effect.fromNullishOr(splitId(serverRows[index])).pipe(Effect.orDie);

                        yield* repository.updateRow(descriptor.tableName, localId, columns);
                    }

                    return { isWritten: true, isSameCurrency, isPending: true };
                }
            }

            const changesZone = ({ syncId, syncZone, values }: SyncRowInterface) => {
                const baseEntries = context.baseEntries ?? [];
                const original = baseEntries.find(row => row.syncId === syncId);
                const sameSide = (row: SyncRowInterface) =>
                    row.syncZone === syncZone && row.values['type'] === values['type'] && row.values['kind'] === values['kind'];

                return isDefined(original) ? original.syncZone !== syncZone : !baseEntries.some(sameSide);
            };

            return { isWritten: false, isSameCurrency, isPending: context.isGated && !(isServerMove && serverRows.some(changesZone)) };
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
                                    ...quoteFields
                                ]),
                                category: category?.syncId ?? null,
                                baseCode: instrument?.code ?? null
                            };
                        })
                    );

                    if (!hasEdit(base, local) || (syncZone === HOUSEHOLD_SYNC_ZONE && !(yield* ownsSharedAccounts([...base, ...local])))) {
                        return;
                    }

                    const { type, exchangeRate, externalId } = stored.decoded.rows[0].values;
                    const payload = yield* stringifySyncJson({
                        destination: syncZone === HOUSEHOLD_SYNC_ZONE ? PERSONAL_SYNC_ZONE : HOUSEHOLD_SYNC_ZONE,
                        accounts: accountKeys(stored.decoded.rows[0]),
                        externalId: externalId ?? null,
                        isAccountDeleted: table === 'accounts',
                        instrumentId,
                        type,
                        exchangeRate: exchangeRate ?? null,
                        base: base.map(row => Object.fromEntries(Object.entries(row).filter(([, value]) => isDefined(value)))),
                        local
                    });

                    yield* recordRepository.upsert({
                        syncZone: MOVED_ENTRIES_SYNC_ZONE,
                        syncId,
                        recordType: MOVED_ENTRIES_SYNC_ZONE,
                        payload
                    });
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
                (edit.isPersonalOnly === true && (decoded.zone !== PERSONAL_SYNC_ZONE || isDefined(movedFrom))) ||
                (!isDestination && !edit.isAccountDeleted) ||
                type !== edit.type ||
                (exchangeRate ?? null) !== edit.exchangeRate ||
                (externalId ?? null) !== edit.externalId ||
                rows.some(row => row.syncZone !== decoded.zone)
            ) {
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
            const saved = yield* recordRepository.find(MOVED_ENTRIES_SYNC_ZONE, unit.decoded.recordName);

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

            for (const { syncId, amount, sequence, baseCode, baseAmount, baseExchangeRate, type, kind } of edit.local) {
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
            yield* recordRepository.remove(MOVED_ENTRIES_SYNC_ZONE, unit.decoded.recordName);

            return true;
        });

        return { toEntryCells, isUnsent, reconcileMove, holdEdits, restoreEdit };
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
