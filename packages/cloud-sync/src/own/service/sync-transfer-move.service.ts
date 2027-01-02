import {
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

import { isDefined, isEmptyArray, isEmptyString, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { SYNC_UNIT } from '../constant/sync-unit.constant';
import { SYNC_VALUATION_FIELDS } from '../constant/sync-valuation-fields.constant';
import { SyncDocRepository } from '../repository/sync-doc.repository';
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

        const readTransfer = (doc: SyncDocType) => {
            const cell = doc[SYNC_UNIT.CORE];
            const core = cell?.[0] ?? {};
            const from = core['fromAccountSyncId'];
            const to = core['toAccountSyncId'];

            if (
                !isDefined(cell) ||
                core['type'] !== TransactionTypeEnum.TRANSFER ||
                !isNotEmptyString(from) ||
                !isNotEmptyString(to) ||
                from === to ||
                isDefined(core['of']) ||
                isDefined(core['fundAccountSyncId']) ||
                isDefined(core['yieldSourceAccountSyncId']) ||
                isDefined(getMergeParent(doc)) ||
                isSyncDocGone(doc)
            ) {
                return null;
            }

            const lines = readSyncLines(core['entries']);
            const credit = lines.find(line => line['type'] === TransactionEntryTypeEnum.CREDIT);
            const debit = lines.find(line => line['type'] === TransactionEntryTypeEnum.DEBIT);
            const fee = lines.find(line => line['type'] === TransactionEntryTypeEnum.FEE);
            const byId = new Map(lines.map(line => [line['syncId'], line]));

            if (
                lines.length !== (isDefined(fee) ? 3 : 2) ||
                byId.size !== lines.length ||
                credit?.['accountSyncId'] !== from ||
                debit?.['accountSyncId'] !== to ||
                (isDefined(fee) && fee['accountSyncId'] !== from && fee['accountSyncId'] !== to) ||
                lines.some(
                    line =>
                        !isNotEmptyString(line['syncId']) ||
                        line['kind'] !== TransactionEntryKindEnum.PRIMARY ||
                        isDefined(line['deletedAt'])
                )
            ) {
                return null;
            }

            return {
                from,
                to,
                core,
                lines,
                byId,
                stamp: cell[1],
                header: omitSyncFields(core, ['fromAccountSyncId', 'toAccountSyncId', 'entries', 'exchangeRate'])
            };
        };

        const isMovedEntry = (before: EncodedSyncFieldsType, after: EncodedSyncFieldsType, base: SyncDocType) => {
            const ignored = ['accountSyncId', ...SYNC_VALUATION_FIELDS];
            const isPrincipal = before['type'] !== TransactionEntryTypeEnum.FEE;
            const isBlankIdCleared = isPrincipal && isEmptyString(before['externalId']) && !isDefined(after['externalId']);
            const original = omitSyncFields(before, isBlankIdCleared ? [...ignored, 'externalId'] : ignored);
            const edited = omitSyncFields(after, ignored);

            if (Equal.equals(original, edited)) {
                return true;
            }

            const code = before['operationInstrumentCode'];
            const amount = before['operationAmount'];
            const bankFields = [
                'externalId',
                'operationInstrumentCode',
                'operationInstrumentCodeDefinition',
                'operationAmount',
                'toIban',
                'mccCategoryCode',
                'providerBalance'
            ];

            return (
                isPrincipal &&
                isNotEmptyString(before['externalId']) &&
                before['externalId'] === base['externalId']?.[0]['externalId'] &&
                ((!isDefined(code) && !isDefined(amount)) || (isNotEmptyString(code) && isNumber(amount))) &&
                Equal.equals({ ...omitSyncFields(original, bankFields), exchangeRate: 1 }, edited)
            );
        };

        const oppositeMoves = (base: SyncDocType, waiting: SyncDocType, received: SyncDocType) => {
            const original = readTransfer(base);
            const local = readTransfer(waiting);
            const remote = readTransfer(received);

            if (
                !isDefined(original) ||
                !isDefined(local) ||
                !isDefined(remote) ||
                local.stamp[2] === remote.stamp[2] ||
                ![local, remote].every(
                    edit =>
                        edit.stamp[0] === 1 &&
                        isLaterSyncStamp(edit.stamp, original.stamp) &&
                        Equal.equals(original.header, edit.header) &&
                        original.lines.length === edit.lines.length
                )
            ) {
                return null;
            }

            const [source, target] = local.from === original.from ? [remote, local] : [local, remote];

            if (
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
            const core = { ...later.core, fromAccountSyncId: source.from, toAccountSyncId: target.to, entries: JSON.stringify(entries) };

            return {
                original,
                from: source.from,
                to: target.to,
                cell: [core, [1, later.stamp[1] + 1, local.stamp[2]]] as const
            };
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
                        .filter(row => row.doc[SYNC_UNIT.CORE]?.[0]['type'] === TransactionTypeEnum.TRANSFER)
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
                            ? oppositeMoves(stored.get(record.syncId) ?? {}, doc, record.doc)
                            : null;

                    return isDefined(move) ? [{ record, ...move }] : [];
                });

                if (isEmptyArray(moves)) {
                    return { records, waiting };
                }

                const accounts = yield* findAccounts(
                    moves.flatMap(({ original, from, to }) => [original.from, original.to, from, to]),
                    records
                );
                const held = new Set<string>();
                const merged = new Map<string, SyncDocType>();

                for (const { record, original, from, to, cell } of moves) {
                    const missing = [from, to].find(id => !accounts.has(id));

                    if (isDefined(missing)) {
                        const payload = yield* stringifySyncJson(record.doc);

                        held.add(record.syncId);
                        yield* pendingRepository.addPending({
                            syncZone: SyncDocStoreEnum.OWN,
                            syncId: record.syncId,
                            recordType: record.recordType,
                            missingRecordType: 'accounts',
                            missingSyncId: missing,
                            payload,
                            systemFields: record.tag
                        });
                    } else if (isCompatible(accounts, original.from, from) && isCompatible(accounts, original.to, to)) {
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
