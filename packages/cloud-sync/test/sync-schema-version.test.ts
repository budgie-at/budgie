import { InstrumentPriceProviderEnum, InstrumentTypeEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { SYNC_INSTRUMENT_DEFINITION_SCHEMA } from '../src/mapping/constant/sync-instrument-definition-schema.constant';
import { SYNC_RECORD_DEFINITIONS } from '../src/mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../src/mapping/constant/sync-record-schema-version.constant';

import snapshot from './sync-schema.snapshot.json';

import type { SyncTableDescriptorInterface } from '../src/mapping/interface/sync-table-descriptor.interface';

const columnsOf = ({ columns }: SyncTableDescriptorInterface) =>
    Object.fromEntries(
        columns.map(column => [
            column.isRequired ? `${column.field} (required)` : column.field,
            column.enumValues?.toSorted() ?? column.kind
        ])
    );

const syncedSchema = {
    version: SYNC_RECORD_SCHEMA_VERSION,
    instrumentDefinition: {
        fields: Object.keys(SYNC_INSTRUMENT_DEFINITION_SCHEMA.fields),
        type: Object.values(InstrumentTypeEnum).toSorted(),
        priceProvider: Object.values(InstrumentPriceProviderEnum).toSorted()
    },
    records: Object.fromEntries(
        Object.values(SYNC_RECORD_DEFINITIONS).map(({ recordType, parent, children, legPrivateEntries }) => [
            recordType,
            Object.fromEntries([
                [parent.tableName, columnsOf(parent)],
                ...[...children, legPrivateEntries].filter(isDefined).map(({ field, descriptor }) => [field, columnsOf(descriptor)])
            ])
        ])
    )
};

it.effect('the synced schema changes only together with SYNC_RECORD_SCHEMA_VERSION', () =>
    Effect.sync(() => {
        const cause =
            SYNC_RECORD_SCHEMA_VERSION === snapshot.version
                ? 'The synced schema changed without a SYNC_RECORD_SCHEMA_VERSION bump: bump it, then'
                : 'SYNC_RECORD_SCHEMA_VERSION changed:';

        expect(syncedSchema, `${cause} update test/sync-schema.snapshot.json`).toEqual(snapshot);
    })
);
