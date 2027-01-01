import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';

import { isDefined, isEmptyArray, isString } from '@rnw-community/shared';

import { SYNC_LINE_FIELDS } from '../constant/sync-line-fields.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';

import { isSyncDocGone } from './is-sync-doc-gone.util';
import { omitSyncFields } from './omit-sync-fields.util';
import { readSyncLines } from './read-sync-lines.util';
import { resolveExternalTransfer } from './resolve-external-transfer.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncDocType } from '../type/sync-doc.type';

const ACCOUNT_TYPE: string = SyncRecordTypeEnum.ACCOUNT;
const TRANSACTION_TYPE: string = SyncRecordTypeEnum.TRANSACTION;
const PARENT = 'parentSyncId';
const NO_STAMP = [0, 0, ''] as const;

export const resolveSyncAccounts = (
    docs: ReadonlyMap<string, SyncDocType>,
    recordTypes: ReadonlyMap<string, string>,
    accounts: ReadonlyMap<string, SyncDocType>
): ReadonlyMap<string, SyncDocType> => {
    const findReplacement = (syncId: string): string | null => {
        const doc = accounts.get(syncId);
        const parent = doc?.[PARENT]?.[0][PARENT];

        return isDefined(doc?.[SYNC_UNIT.GONE]) && isString(parent) ? parent : null;
    };

    const findSurvivor = (syncId: string, path: readonly string[] = []): string => {
        if (path.includes(syncId)) {
            return Arr.sort(path.slice(path.indexOf(syncId)), Order.String)[0];
        }

        const next = findReplacement(syncId);

        return isDefined(next) ? findSurvivor(next, [...path, syncId]) : syncId;
    };

    const survivors = new Map([...accounts.keys()].map(syncId => [syncId, findSurvivor(syncId)]));
    const isReplaced = (syncId: unknown) => isString(syncId) && (survivors.get(syncId) ?? syncId) !== syncId;
    const findGone = (syncId: unknown): EncodedSyncFieldsType =>
        isString(syncId) && !isDefined(findReplacement(syncId)) ? (accounts.get(syncId)?.[SYNC_UNIT.GONE]?.[0] ?? {}) : {};

    const resolveFields = (fields: EncodedSyncFieldsType, isGone: boolean): EncodedSyncFieldsType =>
        Object.fromEntries(
            Object.entries(omitSyncFields(fields, isReplaced(fields['accountSyncId']) && !isGone ? ['deletedAt'] : [])).map(
                ([field, value]) => {
                    if (SYNC_LINE_FIELDS.includes(field)) {
                        return [field, JSON.stringify(readSyncLines(value).map(line => resolveFields(line, isGone)))];
                    }

                    return [field, field.endsWith('SyncId') && isString(value) ? (survivors.get(value) ?? value) : value];
                }
            )
        );

    const resolveAccount = (syncId: string, doc: SyncDocType): SyncDocType => {
        const gone = doc[SYNC_UNIT.GONE];

        if (!isDefined(gone) || !isDefined(findReplacement(syncId))) {
            return doc;
        }

        return isReplaced(syncId)
            ? { ...doc, [SYNC_UNIT.GONE]: [{ deletedAt: gone[1][1], ...gone[0] }, gone[1]] }
            : { ...doc, [SYNC_UNIT.GONE]: [{}, gone[1]], [PARENT]: [{}, doc[PARENT]?.[1] ?? gone[1]] };
    };

    const isExternal = (syncId: unknown) => isString(syncId) && accounts.get(syncId)?.['isExternal']?.[0]['isExternal'] === true;

    const resolvePayment = (doc: SyncDocType): SyncDocType => {
        const [core, coreStamp] = doc[SYNC_UNIT.CORE] ?? [{}, NO_STAMP];
        const goneStamp = doc[SYNC_UNIT.GONE]?.[1] ?? NO_STAMP;
        const lines = readSyncLines(core['entries']).map(line => ({ line, end: findGone(line['accountSyncId']) }));
        const kept = lines.filter(({ end }) => end['isRemoved'] !== true);

        if (isEmptyArray(lines) || isSyncDocGone(doc)) {
            return doc;
        }

        if (isEmptyArray(kept)) {
            return { ...doc, [SYNC_UNIT.GONE]: [lines[0].end, goneStamp] };
        }

        if (kept.every(({ line, end }) => isDefined(line['deletedAt'] ?? end['deletedAt']))) {
            const archived = lines.map(({ line, end }) => ({ ...line, deletedAt: line['deletedAt'] ?? end['deletedAt'] }));

            return {
                ...doc,
                [SYNC_UNIT.CORE]: [{ ...core, entries: JSON.stringify(archived) }, coreStamp],
                [SYNC_UNIT.GONE]: [{ deletedAt: Math.max(...archived.map(line => Number(line.deletedAt))) }, goneStamp]
            };
        }

        return doc;
    };

    return new Map(
        [...docs].map(([syncId, doc]) => {
            const resolved: SyncDocType = Object.fromEntries(
                Object.entries(doc).map(([unit, cell]) => [
                    unit,
                    isDefined(cell) ? [resolveFields(cell[0], isSyncDocGone(doc)), cell[1]] : cell
                ])
            );
            const recordType = recordTypes.get(syncId);

            if (recordType === ACCOUNT_TYPE) {
                return [syncId, resolveAccount(syncId, resolved)];
            }

            return [syncId, recordType === TRANSACTION_TYPE ? resolvePayment(resolveExternalTransfer(resolved, isExternal)) : resolved];
        })
    );
};
