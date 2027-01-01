import { RuleActionTypeEnum } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';

import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';

import { listSyncReferences } from './list-sync-references.util';
import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

const keepInFields = (
    fields: EncodedSyncFieldsType,
    missing: ReadonlySet<string>,
    expected: EncodedSyncFieldsType = {}
): EncodedSyncFieldsType => ({
    ...Object.fromEntries(Object.entries(expected).filter(([, value]) => isString(value) && missing.has(value))),
    ...fields
});

export const keepMissingReferences = (
    fields: EncodedSyncFieldsType,
    missing: ReadonlySet<string>,
    expected: EncodedSyncFieldsType = {}
): EncodedSyncFieldsType => {
    const expectedLines = new Map(readSyncLines(expected['entries']).map(line => [line['syncId'], line]));
    const hasPrimaryTag = readSyncLines(fields['tags']).some(tag => tag['isPrimary'] === true);
    const missingLines = ['tags', 'actions'].flatMap((field): readonly (readonly [string, string])[] => {
        const current = readSyncLines(fields[field]);
        const isExclusive = ({ type }: EncodedSyncFieldsType) => isDefined(type) && type !== RuleActionTypeEnum.ADD_TAG;
        const isReplaced = (line: EncodedSyncFieldsType) => isExclusive(line) && current.some(isExclusive);
        const waiting = readSyncLines(expected[field])
            .filter(line => listSyncReferences(line).some(syncId => missing.has(syncId)) && !isReplaced(line))
            .map(line => (hasPrimaryTag ? { ...line, isPrimary: false } : line));
        const lines = Arr.sort(
            [...current, ...waiting],
            Order.mapInput(Order.String, (line: EncodedSyncFieldsType) => `${line['syncId']}`)
        );

        return isNotEmptyArray(waiting) ? [[field, JSON.stringify(lines)]] : [];
    });

    return {
        ...keepInFields(fields, missing, expected),
        ...(isDefined(fields['entries']) && {
            entries: JSON.stringify(
                readSyncLines(fields['entries']).map(line => keepInFields(line, missing, expectedLines.get(line['syncId'])))
            )
        }),
        ...Object.fromEntries(missingLines)
    };
};
