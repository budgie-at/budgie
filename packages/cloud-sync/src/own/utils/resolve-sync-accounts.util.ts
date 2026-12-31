import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';

import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';

import { SYNC_LINE_FIELDS } from '../constant/sync-line-fields.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';

import { isSyncDocGone } from './is-sync-doc-gone.util';
import { omitSyncFields } from './omit-sync-fields.util';
import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncDocType } from '../type/sync-doc.type';

const ACCOUNT_TYPE: string = SyncRecordTypeEnum.ACCOUNT;
const TRANSACTION_TYPE: string = SyncRecordTypeEnum.TRANSACTION;
const PARENT = 'parentSyncId';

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

    const resolveFields = (fields: EncodedSyncFieldsType): EncodedSyncFieldsType =>
        Object.fromEntries(
            Object.entries(omitSyncFields(fields, isReplaced(fields['accountSyncId']) ? ['deletedAt'] : [])).map(([field, value]) => {
                if (SYNC_LINE_FIELDS.includes(field)) {
                    return [field, JSON.stringify(readSyncLines(value).map(resolveFields))];
                }

                return [field, field.endsWith('SyncId') && isString(value) ? (survivors.get(value) ?? value) : value];
            })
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

    const resolvePayment = (doc: SyncDocType): SyncDocType => {
        const lines = readSyncLines(doc[SYNC_UNIT.CORE]?.[0]['entries']);
        const removals = lines.map(line => findGone(line['accountSyncId'])).filter(({ isRemoved }) => isRemoved === true);
        const [value, stamp] = doc[SYNC_UNIT.GONE] ?? [{}, [0, 0, ''] as const];
        const isShown =
            !lines.some(line => isDefined(line['deletedAt'])) &&
            lines.some(line => !isDefined(findGone(line['accountSyncId'])['deletedAt']));

        if (isNotEmptyArray(lines) && removals.length === lines.length) {
            return { ...doc, [SYNC_UNIT.GONE]: [removals[0], stamp] };
        }

        return isSyncDocGone(doc) && value['isRemoved'] !== true && isShown ? { ...doc, [SYNC_UNIT.GONE]: [{}, stamp] } : doc;
    };

    return new Map(
        [...docs].map(([syncId, doc]) => {
            const resolved: SyncDocType = Object.fromEntries(
                Object.entries(doc).map(([unit, cell]) => [unit, isDefined(cell) ? [resolveFields(cell[0]), cell[1]] : cell])
            );
            const recordType = recordTypes.get(syncId);

            if (recordType === ACCOUNT_TYPE) {
                return [syncId, resolveAccount(syncId, resolved)];
            }

            return [syncId, recordType === TRANSACTION_TYPE ? resolvePayment(resolved) : resolved];
        })
    );
};
