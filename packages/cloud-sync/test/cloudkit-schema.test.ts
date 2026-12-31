import { readFileSync } from 'node:fs';

import { SyncRecordTypeEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { CLOUD_SYNC_RECORDS } from '../src/engine/constant/cloud-sync-records.constant';
import { SYNC_RECORD_DECODERS } from '../src/mapping/constant/sync-record-decoders.constant';

const wireSchema = Schema.Struct({
    properties: Schema.Record(Schema.String, Schema.Struct({ type: Schema.Literals(['number', 'boolean', 'string']) }))
});

const encryptedTypes = { number: 'ENCRYPTED DOUBLE', boolean: 'ENCRYPTED INT64', string: 'ENCRYPTED STRING' };
const metadata = { schemaVersion: 'INT64', booleanFields: encryptedTypes.string };

it.effect('declares every sync field with the type and encryption used by ICloudRecordCodec', () =>
    Effect.gen(function* () {
        const source = readFileSync(new URL('../../app/modules/icloud/schema/Development.ckdb', import.meta.url), 'utf8');
        const records = Object.fromEntries(
            Array.from(source.matchAll(/RECORD TYPE (\w+)\s*\(([^)]*)\);/gu), ([, name, body]) => [
                name,
                Object.fromEntries(Array.from(body.matchAll(/^\s*(\w+)\s+((?:ENCRYPTED )?\w+),/gmu), ([, field, type]) => [field, type]))
            ])
        );

        for (const [name, { schema }] of SYNC_RECORD_DECODERS) {
            const { properties } = yield* Schema.decodeUnknownEffect(wireSchema)(Schema.toJsonSchemaDocument(schema).schema);

            expect.soft(records[name], name).toMatchObject({
                ...metadata,
                ...Object.fromEntries(Object.entries(properties).map(([field, { type }]) => [field, encryptedTypes[type]]))
            });
        }

        for (const name of [
            SyncRecordTypeEnum.ACCOUNT,
            SyncRecordTypeEnum.BANK_INTEGRATION,
            SyncRecordTypeEnum.BUDGET,
            SyncRecordTypeEnum.DEBT_EVENT,
            SyncRecordTypeEnum.RECURRING_SERIES,
            SyncRecordTypeEnum.RULE,
            SyncRecordTypeEnum.TRANSACTION
        ]) {
            expect.soft(records[name], name).toMatchObject({ movedFrom: encryptedTypes.string, movedTo: encryptedTypes.string });
        }

        for (const name of [SyncRecordTypeEnum.ACCOUNT, SyncRecordTypeEnum.BUDGET]) {
            expect.soft(records[name], name).toMatchObject({ ownerId: encryptedTypes.string });
        }

        expect.soft(records[SyncRecordTypeEnum.TRANSACTION_LEG]).toMatchObject({ privateOwnerName: encryptedTypes.string });
        expect(records[CLOUD_SYNC_RECORDS.metaRecordType]).toMatchObject({ ...metadata, lineageId: encryptedTypes.string });
        expect(records[CLOUD_SYNC_RECORDS.deviceRecordType]).toMatchObject({
            ...metadata,
            installId: encryptedTypes.string,
            lastSyncedAt: encryptedTypes.number,
            deviceName: encryptedTypes.string
        });
        expect(records[CLOUD_SYNC_RECORDS.docRecordType]).toMatchObject({ ...metadata, doc: encryptedTypes.string });
    })
);
