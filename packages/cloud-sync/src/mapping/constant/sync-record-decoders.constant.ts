import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as SchemaGetter from 'effect/SchemaGetter';

import { isDefined } from '@rnw-community/shared';

import { SyncColumnKindEnum } from '../enum/sync-column-kind.enum';
import { SyncLinkRoleEnum } from '../enum/sync-link-role.enum';

import { SYNC_INSTRUMENT_DEFINITION_SCHEMA } from './sync-instrument-definition-schema.constant';
import { SYNC_RECORD_DEFINITIONS } from './sync-record-definitions.constant';

import type { SyncColumnDescriptorInterface } from '../interface/sync-column-descriptor.interface';
import type { SyncRecordDecoderInterface } from '../interface/sync-record-decoder.interface';
import type { SyncRecordDefinitionInterface } from '../interface/sync-record-definition.interface';
import type { SyncTableDescriptorInterface } from '../interface/sync-table-descriptor.interface';

const RejectedGroupSyncIdsSchema = Schema.Array(Schema.NonEmptyString).check(
    Schema.makeFilter(syncIds => syncIds.every((syncId, index) => index === 0 || syncIds[index - 1] < syncId))
);
const RejectedGroupMemberSyncIdsSchema = RejectedGroupSyncIdsSchema.check(Schema.isMinLength(1)).pipe(Schema.fromJsonString);
const RejectedGroupTransferMemberSyncIdsSchema = RejectedGroupSyncIdsSchema.pipe(Schema.fromJsonString);

const SYNC_ROW_FILTERS: Readonly<Record<string, (row: Readonly<Record<string, unknown>>) => boolean>> = {
    transaction_rejected_groups: row => {
        const memberSyncIds = Schema.decodeUnknownOption(RejectedGroupMemberSyncIdsSchema)(row['memberSyncIds']);
        const transferMemberSyncIds = Schema.decodeUnknownOption(RejectedGroupTransferMemberSyncIdsSchema)(row['transferMemberSyncIds']);

        return (
            Option.isSome(memberSyncIds) &&
            Option.isSome(transferMemberSyncIds) &&
            transferMemberSyncIds.value.every(syncId => memberSyncIds.value.includes(syncId))
        );
    }
};

const buildValueSchema = (column: SyncColumnDescriptorInterface): Schema.ConstraintDecoder<unknown> => {
    if (isDefined(column.reference)) {
        return Schema.String;
    }

    if (column.kind === SyncColumnKindEnum.TEXT) {
        return isDefined(column.enumValues) ? Schema.Literals(column.enumValues) : Schema.String;
    }

    return column.kind === SyncColumnKindEnum.BOOLEAN ? Schema.Boolean : Schema.Finite;
};

const buildFields = ({ columns }: SyncTableDescriptorInterface): Record<string, Schema.ConstraintDecoder<unknown>> =>
    Object.fromEntries(
        columns.flatMap((column): (readonly [string, Schema.ConstraintDecoder<unknown>])[] => [
            [column.field, column.isRequired ? buildValueSchema(column) : Schema.optionalKey(buildValueSchema(column))],
            ...(column.reference?.tableName === 'instruments'
                ? [
                      [
                          `${column.field}Definition`,
                          SYNC_INSTRUMENT_DEFINITION_SCHEMA.pipe(Schema.fromJsonString, Schema.optionalKey)
                      ] as const
                  ]
                : [])
        ])
    );

const buildLinkFields = (linkRole: SyncLinkRoleEnum | null): Record<string, Schema.ConstraintDecoder<unknown>> => {
    if (linkRole === SyncLinkRoleEnum.HOME) {
        return { linkId: Schema.optionalKey(Schema.String), legCount: Schema.optionalKey(Schema.Finite) };
    }

    return linkRole === SyncLinkRoleEnum.LEG ? { linkId: Schema.String } : {};
};

const buildRowsSchema = (descriptor: SyncTableDescriptorInterface): Schema.ConstraintDecoder<unknown> => {
    const rowFilter = SYNC_ROW_FILTERS[descriptor.tableName];
    const rowsSchema = Schema.Array(Schema.Struct(buildFields(descriptor)));

    return (
        isDefined(rowFilter)
            ? rowsSchema.pipe(
                  Schema.decodeTo(rowsSchema, {
                      decode: SchemaGetter.transform(rows => rows.filter(rowFilter)),
                      encode: SchemaGetter.transform(rows => rows)
                  })
              )
            : rowsSchema
    ).pipe(Schema.fromJsonString, Schema.optionalKey);
};

const buildDecoder = (definition: SyncRecordDefinitionInterface): SyncRecordDecoderInterface => ({
    definition,
    schema: Schema.Struct({
        ...buildFields(definition.parent),
        ...Object.fromEntries(definition.children.map(child => [child.field, buildRowsSchema(child.descriptor)])),
        ...(isDefined(definition.legPrivateEntries)
            ? { [definition.legPrivateEntries.field]: buildRowsSchema(definition.legPrivateEntries.descriptor) }
            : {}),
        ...buildLinkFields(definition.linkRole)
    })
});

export const SYNC_RECORD_DECODERS: ReadonlyMap<string, SyncRecordDecoderInterface> = new Map(
    Object.values(SYNC_RECORD_DEFINITIONS).map((definition): [string, SyncRecordDecoderInterface] => [
        definition.recordType,
        buildDecoder(definition)
    ])
);
