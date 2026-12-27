import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import type { SyncIncomingRecordInterface, SyncWireValueType } from '@budgie/cloud-sync';

const recordSchema = Schema.Struct({
    recordType: Schema.String,
    recordName: Schema.String,
    zone: Schema.String,
    schemaVersion: Schema.Finite,
    encryptedFields: Schema.Record(Schema.String, Schema.Unknown)
});
const entriesSchema = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)));

export const openRecord = ({ record }: SyncIncomingRecordInterface) => Schema.decodeUnknownSync(recordSchema)(record);

export const editRecord = (
    incoming: SyncIncomingRecordInterface,
    fields: Readonly<Record<string, SyncWireValueType | null>>
): SyncIncomingRecordInterface => {
    const record = openRecord(incoming);

    return { systemFields: 'edited', record: { ...record, encryptedFields: { ...record.encryptedFields, ...fields } } };
};

export const deletionOf = (incoming: SyncIncomingRecordInterface) => {
    const { recordType, recordName, zone } = openRecord(incoming);

    return { recordType, recordName, zone };
};

export const entriesIn = (incoming: SyncIncomingRecordInterface) =>
    Schema.decodeEffect(entriesSchema)(String(openRecord(incoming).encryptedFields['entries']));

export const editFirstEntry = (incoming: SyncIncomingRecordInterface, fields: Readonly<Record<string, unknown>>) =>
    entriesIn(incoming).pipe(
        Effect.flatMap(([entry, ...others]) => Schema.encodeEffect(entriesSchema)([{ ...entry, ...fields }, ...others])),
        Effect.map(entries => editRecord(incoming, { entries }))
    );
