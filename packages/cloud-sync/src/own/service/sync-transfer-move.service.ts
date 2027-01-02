import {
    CategorySourceEnum,
    SyncDocStoreEnum,
    SyncRecordTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isEmptyString, isNotEmptyArray, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { SYNC_VALUATION_FIELDS } from '../constant/sync-valuation-fields.constant';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { findOnlyCategoryLine } from '../utils/find-only-category-line.util';
import { getMergeParent } from '../utils/get-merge-parent.util';
import { isLaterSyncStamp } from '../utils/is-later-sync-stamp.util';
import { isSyncDocGone } from '../utils/is-sync-doc-gone.util';
import { omitSyncFields } from '../utils/omit-sync-fields.util';
import { pickLaterSyncUnits } from '../utils/pick-later-sync-units.util';
import { readSyncLines } from '../utils/read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncStoredDocInterface } from '../interface/sync-stored-doc.interface';
import type { SyncDocType } from '../type/sync-doc.type';

export class SyncTransferMoveService extends Context.Service<SyncTransferMoveService>()('@budgie/cloud-sync/SyncTransferMoveService', {
    make: Effect.gen(function* () {
        const docRepository = yield* SyncDocRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const transactionType: string = SyncRecordTypeEnum.TRANSACTION;
        const accountType: string = SyncRecordTypeEnum.ACCOUNT;

        const readSides = (core: EncodedSyncFieldsType) => {
            const from = core['fromAccountSyncId'];
            const to = core['toAccountSyncId'];

            if (core['type'] === TransactionTypeEnum.EXPENSE && isNotEmptyString(from) && !isDefined(to)) {
                return { from, to: null };
            }

            if (core['type'] === TransactionTypeEnum.INCOME && isNotEmptyString(to) && !isDefined(from)) {
                return { from: null, to };
            }

            return core['type'] === TransactionTypeEnum.TRANSFER && isNotEmptyString(from) && isNotEmptyString(to) && from !== to
                ? { from, to }
                : null;
        };

        const readPayment = (doc: SyncDocType) => {
            const cell = doc[SYNC_UNIT.CORE];
            const core = cell?.[0] ?? {};
            const sides = readSides(core);

            if (
                !isDefined(cell) ||
                !isDefined(sides) ||
                isDefined(core['fundAccountSyncId']) ||
                isDefined(core['yieldSourceAccountSyncId']) ||
                isSyncDocGone(doc)
            ) {
                return null;
            }

            const { from, to } = sides;
            const lines = readSyncLines(core['entries']);
            const credit = lines.filter(line => line['type'] === TransactionEntryTypeEnum.CREDIT);
            const debit = lines.filter(line => line['type'] === TransactionEntryTypeEnum.DEBIT);
            const fees = lines.filter(line => line['type'] === TransactionEntryTypeEnum.FEE);
            const byId = new Map(lines.map(line => [line['syncId'], line]));

            if (
                lines.length !== credit.length + debit.length + fees.length ||
                byId.size !== lines.length ||
                isDefined(from) !== isNotEmptyArray(credit) ||
                isDefined(to) !== isNotEmptyArray(debit) ||
                credit.some(line => line['accountSyncId'] !== from) ||
                debit.some(line => line['accountSyncId'] !== to) ||
                fees.some(line => line['accountSyncId'] !== from && line['accountSyncId'] !== to) ||
                lines.some(
                    line =>
                        !isNotEmptyString(line['syncId']) ||
                        !isNumber(line['amount']) ||
                        line['kind'] !== TransactionEntryKindEnum.PRIMARY ||
                        isDefined(line['deletedAt'])
                )
            ) {
                return null;
            }

            return {
                from,
                to,
                isStandaloneTransfer:
                    credit.length === 1 &&
                    debit.length === 1 &&
                    fees.length <= 1 &&
                    !isDefined(core['of']) &&
                    !isDefined(getMergeParent(doc)),
                core,
                lines,
                byId,
                category: doc[SYNC_UNIT.CATEGORY]?.[0],
                stamp: cell[1],
                header: omitSyncFields(core, ['fromAccountSyncId', 'toAccountSyncId', 'entries', 'exchangeRate'])
            };
        };

        const hasOperation = (line: EncodedSyncFieldsType) =>
            isNotEmptyString(line['operationInstrumentCode']) && isNumber(line['operationAmount']);
        const hasValidOperation = (line: EncodedSyncFieldsType) =>
            (!isDefined(line['operationInstrumentCode']) && !isDefined(line['operationAmount'])) || hasOperation(line);

        const operationFields = ['operationInstrumentCode', 'operationInstrumentCodeDefinition', 'operationAmount'];
        const quoteFields = ['quotedInstrumentCode', 'quotedInstrumentCodeDefinition', 'quotedAmount', 'quotedUnitPrice'];
        const resetFields = ['externalId', ...operationFields, 'toIban', 'providerBalance'];
        const bankFields = [...resetFields, 'mccCategoryCode'];
        const resetBankEntry = (line: EncodedSyncFieldsType, keepMcc = false) => ({
            ...omitSyncFields(line, keepMcc ? resetFields : bankFields),
            exchangeRate: 1
        });
        const isBankEntry = (line: EncodedSyncFieldsType, base: SyncDocType) =>
            line['type'] !== TransactionEntryTypeEnum.FEE &&
            isNotEmptyString(line['externalId']) &&
            line['externalId'] === base['externalId']?.[0]['externalId'] &&
            hasValidOperation(line);
        const isBankReset = (before: EncodedSyncFieldsType, after: EncodedSyncFieldsType, base: SyncDocType) =>
            (before['type'] !== TransactionEntryTypeEnum.FEE &&
                hasOperation(before) &&
                Equal.equals(omitSyncFields(before, operationFields), after)) ||
            (isBankEntry(before, base) && Equal.equals(resetBankEntry(before, isDefined(after['mccCategoryCode'])), after));

        const isMovedEntry = (before: EncodedSyncFieldsType, after: EncodedSyncFieldsType, base: SyncDocType) => {
            const ignored = ['accountSyncId', ...SYNC_VALUATION_FIELDS];
            const isPrincipal = before['type'] !== TransactionEntryTypeEnum.FEE;
            const isBlankIdCleared = isPrincipal && isEmptyString(before['externalId']) && !isDefined(after['externalId']);
            const original = omitSyncFields(before, isBlankIdCleared ? [...ignored, 'externalId'] : ignored);
            const edited = omitSyncFields(after, ignored);

            return Equal.equals(original, edited) || (isBankEntry(before, base) && Equal.equals(resetBankEntry(original), edited));
        };

        const mergeBankEdit = (
            line: EncodedSyncFieldsType,
            moved: EncodedSyncFieldsType,
            edited: EncodedSyncFieldsType,
            base: SyncDocType
        ) => {
            const clearedQuote = line['amount'] !== edited['amount'] && quoteFields.every(field => !isDefined(edited[field]));
            const retainedOperation = line['amount'] === edited['amount'] && operationFields.every(field => line[field] === edited[field]);
            const ignored = [
                'amount',
                'categorySyncId',
                'categorySource',
                ...SYNC_VALUATION_FIELDS,
                ...(clearedQuote ? quoteFields : []),
                ...(retainedOperation ? operationFields : [])
            ];
            const comparable = omitSyncFields(edited, ignored);
            const original = omitSyncFields(line, ignored);

            if (!Equal.equals(comparable, original) && !isBankReset(original, comparable, base)) {
                return null;
            }

            return { ...omitSyncFields(edited, bankFields), ...omitSyncFields(moved, [...ignored, 'accountSyncId']) };
        };

        const confirmsCategory = (original: EncodedSyncFieldsType | undefined, moved: EncodedSyncFieldsType | undefined) =>
            isNotEmptyString(original?.['categorySyncId']) &&
            original['type'] !== TransactionEntryTypeEnum.FEE &&
            moved?.['categorySource'] === CategorySourceEnum.USER &&
            moved['categorySyncId'] === original['categorySyncId'];

        const moveWithEdit = (
            base: SyncDocType,
            original: NonNullable<ReturnType<typeof readPayment>>,
            mover: NonNullable<ReturnType<typeof readPayment>>,
            editor: NonNullable<ReturnType<typeof readPayment>>
        ) => {
            const movedCategory = mover.category ?? original.category;
            const splitFrom = isDefined(findOnlyCategoryLine(editor.lines)) ? null : findOnlyCategoryLine(mover.lines);

            if (
                (mover.from === original.from && mover.to === original.to) ||
                original.core['exchangeRate'] !== mover.core['exchangeRate'] ||
                original.lines.length !== mover.lines.length ||
                (isDefined(splitFrom) && movedCategory?.['categorySyncId'] !== original.category?.['categorySyncId']) ||
                !editor.lines.every(hasValidOperation)
            ) {
                return null;
            }

            const { from, to } = mover;
            const entries = new Map(editor.byId);
            const cleared: EncodedSyncFieldsType[] = [];
            const targetAccount = (line: EncodedSyncFieldsType) => (line['accountSyncId'] === original.from ? from : to);
            const ignored = ['accountSyncId', ...SYNC_VALUATION_FIELDS];

            for (const line of original.lines) {
                const moved = mover.byId.get(line['syncId']);

                if (!isDefined(moved) || moved['accountSyncId'] !== targetAccount(line)) {
                    return null;
                }

                const omitted = confirmsCategory(line, moved) ? [...ignored, 'categorySource'] : ignored;
                const before = omitSyncFields(line, omitted);
                const after = omitSyncFields(moved, omitted);

                if (!Equal.equals(before, after)) {
                    if (line['accountSyncId'] === moved['accountSyncId'] || !isBankReset(before, after, base)) {
                        return null;
                    }

                    cleared.push(line);
                    const edited = editor.byId.get(line['syncId']);

                    if (isDefined(edited)) {
                        const merged = mergeBankEdit(line, moved, edited, base);

                        if (!isDefined(merged)) {
                            return null;
                        }

                        entries.set(line['syncId'], merged);
                    }
                }
            }

            const remap = (line: EncodedSyncFieldsType) => {
                const isSplit = !original.byId.has(line['syncId']) && cleared.some(source => source['type'] === line['type']);
                const wasSingle = line['syncId'] === splitFrom?.['syncId'];
                const category = wasSingle ? original.category : original.byId.get(line['syncId']);
                const moved = wasSingle ? mover.category : mover.byId.get(line['syncId']);
                const isConfirmed =
                    confirmsCategory(category, moved) &&
                    line['categorySyncId'] === category?.['categorySyncId'] &&
                    line['categorySource'] === category['categorySource'];

                return {
                    ...(isSplit ? resetBankEntry(line) : line),
                    ...(isConfirmed && { categorySource: CategorySourceEnum.USER }),
                    accountSyncId: targetAccount(line)
                };
            };

            return {
                from,
                to,
                core: {
                    ...editor.core,
                    ...(isDefined(from) && { fromAccountSyncId: from }),
                    ...(isDefined(to) && { toAccountSyncId: to }),
                    entries: JSON.stringify([...entries.values()].map(remap))
                }
            };
        };

        const oppositeMoves = (
            base: SyncDocType,
            original: NonNullable<ReturnType<typeof readPayment>>,
            local: NonNullable<ReturnType<typeof readPayment>>,
            remote: NonNullable<ReturnType<typeof readPayment>>
        ) => {
            const [source, target] = local.from === original.from ? [remote, local] : [local, remote];

            if (
                ![original, source, target].every(payment => payment.isStandaloneTransfer) ||
                ![source, target].every(edit => edit.stamp[0] === 1 && original.lines.length === edit.lines.length) ||
                !isDefined(source.from) ||
                !isDefined(target.to) ||
                source.from === original.from ||
                source.to !== original.to ||
                target.from !== original.from ||
                target.to === original.to ||
                source.from === target.to
            ) {
                return null;
            }

            const entries: EncodedSyncFieldsType[] = [];

            for (const line of original.lines) {
                const isSource = line['accountSyncId'] === original.from;
                const moved = (isSource ? source : target).byId.get(line['syncId']);
                const unchanged = (isSource ? target : source).byId.get(line['syncId']);

                if (
                    !isDefined(moved) ||
                    !isDefined(unchanged) ||
                    moved['accountSyncId'] !== (isSource ? source.from : target.to) ||
                    !Equal.equals(omitSyncFields(line, SYNC_VALUATION_FIELDS), omitSyncFields(unchanged, SYNC_VALUATION_FIELDS)) ||
                    !isMovedEntry(line, moved, base)
                ) {
                    return null;
                }

                entries.push(moved);
            }

            const later = isLaterSyncStamp(local.stamp, remote.stamp) ? local : remote;
            const { from } = source;
            const { to } = target;

            return {
                from,
                to,
                core: { ...later.core, fromAccountSyncId: from, toAccountSyncId: to, entries: JSON.stringify(entries) }
            };
        };

        const reconcile = (base: SyncDocType, waiting: SyncDocType, received: SyncDocType) => {
            const original = readPayment(base);
            const local = readPayment(waiting);
            const remote = readPayment(received);

            if (
                !isDefined(original) ||
                !isDefined(local) ||
                !isDefined(remote) ||
                local.stamp[2] === remote.stamp[2] ||
                ![local, remote].every(edit => isLaterSyncStamp(edit.stamp, original.stamp) && Equal.equals(original.header, edit.header))
            ) {
                return null;
            }

            const [mover, editor] = local.from === original.from && local.to === original.to ? [remote, local] : [local, remote];
            const combined =
                editor.from === original.from && editor.to === original.to
                    ? moveWithEdit(base, original, mover, editor)
                    : oppositeMoves(base, original, local, remote);

            if (!isDefined(combined)) {
                return null;
            }

            const pairs = (['from', 'to'] as const).flatMap(side => {
                const before = original[side];
                const after = combined[side];

                return isDefined(before) && isDefined(after) && before !== after ? [[before, after] as const] : [];
            });
            const rank = Math.max(local.stamp[0], remote.stamp[0]);
            const time = Math.max(local.stamp[1], remote.stamp[1]) + 1;

            return { pairs, cell: [combined.core, [rank, time, local.stamp[2]]] as const };
        };

        const findAccounts = Effect.fnUntraced(function* (ids: readonly string[], received: readonly SyncStoredDocInterface[]) {
            const stored = yield* docRepository.findDocs(SyncDocStoreEnum.OWN, ids);
            const accounts = new Map(
                [...stored, ...received].filter(row => row.recordType === accountType).map(row => [row.syncId, row.doc])
            );

            for (const { syncId, doc } of yield* docRepository.findDocs(SyncDocStoreEnum.WAITING, ids)) {
                const account = accounts.get(syncId) ?? {};

                accounts.set(syncId, { ...account, ...pickLaterSyncUnits(doc, account) });
            }

            return accounts;
        });

        const isCompatible = (accounts: ReadonlyMap<string, SyncDocType>, before: string, after: string) => {
            const code = accounts.get(before)?.['instrumentCode']?.[0]['instrumentCode'];
            const account = accounts.get(after);

            return (
                isNotEmptyString(code) &&
                isDefined(account) &&
                code === account['instrumentCode']?.[0]['instrumentCode'] &&
                !isSyncDocGone(account) &&
                account['isActive']?.[0]['isActive'] !== false &&
                account['isExternal']?.[0]['isExternal'] !== true &&
                !(isDefined(account[SYNC_UNIT.GONE]) && isDefined(account['parentSyncId']?.[0]['parentSyncId']))
            );
        };

        return {
            resume: Effect.fn('SyncTransferMoveService.resume')(function* (records: readonly SyncStoredDocInterface[]) {
                const incoming = new Set(records.map(row => row.syncId));
                const held = yield* docRepository.takeHeldTransfers([...incoming]);

                return [...records, ...held.filter(row => !incoming.has(row.syncId))];
            }),
            merge: Effect.fn('SyncTransferMoveService.merge')(function* (
                records: readonly SyncStoredDocInterface[],
                waiting: readonly SyncStoredDocInterface[],
                own: readonly SyncStoredDocInterface[]
            ) {
                const local = new Map(
                    waiting
                        .filter(row => row.recordType === transactionType && isDefined(row.doc[SYNC_UNIT.CORE]))
                        .map(row => [row.syncId, row.doc])
                );

                if (local.size === 0) {
                    return { records, waiting };
                }

                const stored = new Map(own.map(row => [row.syncId, row.doc]));
                const moves = records.flatMap(record => {
                    const doc = local.get(record.syncId);
                    const move =
                        record.recordType === transactionType && isDefined(doc)
                            ? reconcile(stored.get(record.syncId) ?? {}, doc, record.doc)
                            : null;

                    return isDefined(move) ? [{ record, ...move }] : [];
                });

                if (isEmptyArray(moves)) {
                    return { records, waiting };
                }

                const accounts = yield* findAccounts(
                    moves.flatMap(({ pairs }) => pairs.flat()),
                    records
                );
                const held = new Set<string>();
                const merged = new Map<string, SyncDocType>();

                for (const { record, pairs, cell } of moves) {
                    const missing = pairs.find(([, after]) => !accounts.has(after));

                    if (isDefined(missing)) {
                        const payload = yield* stringifySyncJson(record.doc);

                        held.add(record.syncId);
                        yield* pendingRepository.addPending({
                            syncZone: SyncDocStoreEnum.OWN,
                            syncId: record.syncId,
                            recordType: record.recordType,
                            missingRecordType: 'accounts',
                            missingSyncId: missing[1],
                            payload,
                            systemFields: record.tag
                        });
                    } else if (pairs.every(([before, after]) => isCompatible(accounts, before, after))) {
                        merged.set(record.syncId, { [SYNC_UNIT.CORE]: cell });
                    }
                }

                const ready = (row: SyncStoredDocInterface) => !held.has(row.syncId);

                return {
                    records: records.filter(ready),
                    waiting: waiting.filter(ready).map(row => ({ ...row, doc: { ...row.doc, ...merged.get(row.syncId) } }))
                };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncTransferMoveService, SyncTransferMoveService.make).pipe(
        Layer.provide([SyncDocRepository.layer, SyncPendingRepository.layer])
    );
}
