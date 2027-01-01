import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { SYNC_LINE_KEYS } from '../constant/sync-line-keys.constant';
import { SYNC_UNIT_BY_FIELD } from '../constant/sync-unit-by-field.constant';
import { SYNC_UNIT_COLUMNS } from '../constant/sync-unit-columns.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';

import { findOnlyCategoryLine } from './find-only-category-line.util';
import { omitSyncFields } from './omit-sync-fields.util';
import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncMergeLinksInterface } from '../interface/sync-merge-links.interface';

const SYNC_CATEGORY_FIELDS = ['categorySyncId', 'categorySource'];

const liveLast = Order.mapInput(Order.Boolean, (line: EncodedSyncFieldsType) => !isDefined(line['deletedAt']));

const splitLines = (fields: EncodedSyncFieldsType): Readonly<Record<string, EncodedSyncFieldsType>> => {
    const lines = readSyncLines(fields['entries']).map(line => omitSyncFields(line, ['originalTransactionSyncId', 'updatedAt']));
    const only = findOnlyCategoryLine(lines);
    const entries = JSON.stringify(lines.map(line => (line === only ? omitSyncFields(line, SYNC_CATEGORY_FIELDS) : line)));

    return {
        [SYNC_UNIT.CORE]: isNotEmptyArray(lines) ? { entries } : {},
        ...(isDefined(only) && {
            [SYNC_UNIT.CATEGORY]: Object.fromEntries(Object.entries(only).filter(([field]) => SYNC_CATEGORY_FIELDS.includes(field)))
        })
    };
};

export const splitSyncUnits = (
    recordType: string,
    fields: EncodedSyncFieldsType,
    { type, sources }: SyncMergeLinksInterface
): Readonly<Record<string, EncodedSyncFieldsType>> => {
    const units: Record<string, EncodedSyncFieldsType> = Object.fromEntries(
        [...SYNC_UNIT_COLUMNS[recordType].keys()]
            .filter(unit => unit !== SYNC_UNIT.CATEGORY && !isDefined(SYNC_LINE_KEYS[unit]))
            .map(unit => [unit, {}])
    );
    const add = (unit: string, values: EncodedSyncFieldsType) => {
        units[unit] = Object.assign(units[unit] ?? {}, values);
    };

    for (const [field, key] of Object.entries(SYNC_LINE_KEYS)) {
        for (const line of Arr.sort(readSyncLines(fields[field]), liveLast)) {
            units[`${field}/${line[key]}`] = omitSyncFields(line, ['updatedAt']);
        }
    }

    for (const [field, value] of Object.entries(omitSyncFields(fields, ['entries', ...Object.keys(SYNC_LINE_KEYS)]))) {
        const unit = SYNC_UNIT_BY_FIELD[recordType][field] ?? field;

        if (isNotEmptyString(unit)) {
            add(unit, { [field]: value });
        }
    }

    if (isDefined(units[SYNC_UNIT.INTO]?.['consolidationParentTransactionSyncId']) && isDefined(type)) {
        add(SYNC_UNIT.INTO, { consolidationType: type });
    }

    if (isNotEmptyArray(sources)) {
        add(SYNC_UNIT.CORE, { of: Arr.sort(sources, Order.String).join(',') });
    }

    for (const [unit, values] of Object.entries(isNotEmptyString(fields['entries']) ? splitLines(fields) : {})) {
        add(unit, values);
    }

    return units;
};
