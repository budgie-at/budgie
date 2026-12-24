import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isArray, isDefined, isRecord } from '@rnw-community/shared';

import { SYNC_RECORD_DECODERS } from '../src/mapping/constant/sync-record-decoders.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../src/mapping/constant/sync-record-schema-version.constant';

import snapshots from './sync-schema.snapshot.json';

import type { SyncTableDescriptorInterface } from '../src/mapping/interface/sync-table-descriptor.interface';

const rowRulesOf = ({ columns }: SyncTableDescriptorInterface) =>
    Object.fromEntries(
        columns.map(({ field, kind, isNullable, reference }) => [
            field,
            [kind, isNullable ? 'nullable' : null, reference?.tableName].filter(isDefined).join(' ')
        ])
    );

const syncedSchema = Object.fromEntries(
    [...SYNC_RECORD_DECODERS].map(([recordType, { schema, definition }]) => [
        recordType,
        {
            wire: Schema.toJsonSchemaDocument(schema),
            rows: Object.fromEntries(
                [
                    { field: definition.parent.tableName, descriptor: definition.parent },
                    ...definition.children,
                    definition.legPrivateEntries
                ]
                    .filter(isDefined)
                    .map(({ field, descriptor }) => [field, rowRulesOf(descriptor)] as const)
            )
        }
    ])
);

const sortArrays = (value: unknown): unknown => {
    if (isArray(value)) {
        return value.map(sortArrays).toSorted((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
    }

    return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, sortArrays(entry)])) : value;
};

it.effect('the synced schema changes only together with SYNC_RECORD_SCHEMA_VERSION', () =>
    Effect.sync(() => {
        expect(
            { versions: Object.keys(snapshots), schema: sortArrays(syncedSchema) },
            'Bump SYNC_RECORD_SCHEMA_VERSION and add a new entry under that number to test/sync-schema.snapshot.json. Never edit or remove an existing entry.'
        ).toEqual({
            versions: Array.from({ length: SYNC_RECORD_SCHEMA_VERSION }, (_, index) => `${index + 1}`),
            schema: sortArrays(new Map<string, unknown>(Object.entries(snapshots)).get(`${SYNC_RECORD_SCHEMA_VERSION}`))
        });
    })
);
