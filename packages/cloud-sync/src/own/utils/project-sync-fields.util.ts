import { SyncRecordTypeEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_LINE_KEYS } from '../constant/sync-line-keys.constant';
import { SYNC_UNIT } from '../constant/sync-unit.constant';

import { findOnlyCategoryLine } from './find-only-category-line.util';
import { isSyncDocGone } from './is-sync-doc-gone.util';
import { omitSyncFields } from './omit-sync-fields.util';
import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncDocType } from '../type/sync-doc.type';
import type { SyncMergeGraphType } from '../type/sync-merge-graph.type';

const TRANSACTION_TYPE: string = SyncRecordTypeEnum.TRANSACTION;

const listUnitLines = (doc: SyncDocType, field: string): readonly EncodedSyncFieldsType[] =>
    Object.entries(doc)
        .filter(([unit]) => unit.startsWith(`${field}/`))
        .map(([, cell]) => cell?.[0] ?? {})
        .filter(line => isDefined(line['syncId']));

const REMOVED_FIELDS = [
    'externalId',
    'iban',
    'integrationSyncId',
    'externalIds',
    'conditions',
    'actions',
    'transactionSyncId',
    'transactionEntrySyncId',
    ...Object.keys(SYNC_LINE_KEYS)
];

const joinSyncUnits = (doc: SyncDocType): EncodedSyncFieldsType => {
    const fields: EncodedSyncFieldsType = Object.fromEntries(
        Object.entries(doc).flatMap(([unit, cell]) =>
            isDefined(cell) && unit !== SYNC_UNIT.CATEGORY && !unit.includes('/') ? Object.entries(cell[0]) : []
        )
    );
    const lines = readSyncLines(fields['entries']);
    const only = findOnlyCategoryLine(lines);
    const category = doc[SYNC_UNIT.CATEGORY]?.[0] ?? {};

    return {
        ...omitSyncFields(fields, ['of', 'isRemoved', 'entries']),
        ...(isNotEmptyArray(lines) && {
            entries: JSON.stringify(lines.map(line => (line === only ? { ...line, ...category } : line)))
        }),
        ...Object.fromEntries(
            Object.keys(SYNC_LINE_KEYS)
                .map(field => [field, listUnitLines(doc, field)] as const)
                .filter(([, unitLines]) => isNotEmptyArray(unitLines))
                .map(([field, unitLines]) => [field, JSON.stringify(unitLines)])
        )
    };
};

export const projectSyncFields = (
    recordType: string,
    syncId: string,
    doc: SyncDocType,
    graph: SyncMergeGraphType
): EncodedSyncFieldsType => {
    const fields = joinSyncUnits(doc);
    const isRemoved = doc[SYNC_UNIT.GONE]?.[0]['isRemoved'] === true;

    if (recordType !== TRANSACTION_TYPE) {
        return omitSyncFields(fields, isRemoved ? REMOVED_FIELDS : []);
    }

    const parent = graph.findParent(syncId);
    const type = graph.findType(syncId);
    const isFallenApart = !graph.isReal(syncId) && !isSyncDocGone(doc);

    return {
        ...omitSyncFields(fields, [
            'consolidationParentTransactionSyncId',
            'consolidationType',
            ...(isFallenApart || isRemoved ? ['entries'] : []),
            ...(isFallenApart || isSyncDocGone(doc) ? ['receipts'] : [])
        ]),
        ...(isDefined(parent) && { consolidationParentTransactionSyncId: parent }),
        ...(isDefined(type) && { consolidationType: type }),
        ...(isFallenApart && isDefined(fields['operatedAt']) && { deletedAt: fields['operatedAt'] })
    };
};
