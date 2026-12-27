import { SyncRecordTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { SYNC_MOVED_FROM_FIELD, SYNC_MOVED_TO_FIELD } from '../../apply/constant/sync-moved-fields.constant';
import { SYNC_LABEL_RECORD_TYPES } from '../constant/sync-label-record-types.constant';
import { SYNC_RECORD_DEFINITIONS } from '../constant/sync-record-definitions.constant';
import { SyncLinkRoleEnum } from '../enum/sync-link-role.enum';

import type { SyncRecordInterface } from '../interface/sync-record.interface';

const UNMOVED_RECORD_TYPES = new Set([...SYNC_LABEL_RECORD_TYPES, SyncRecordTypeEnum.TRANSACTION_LEG]);

export const listClearedSyncFields = (
    record: Pick<SyncRecordInterface, 'recordType'> & { readonly encryptedFields: Readonly<Record<string, unknown>> }
): readonly string[] => {
    const definition = SYNC_RECORD_DEFINITIONS[record.recordType];
    const fields = [
        ...definition.parent.columns.map(column => column.field),
        ...definition.children.map(child => child.field),
        ...(isDefined(definition.legPrivateEntries) ? [definition.legPrivateEntries.field] : []),
        ...(definition.linkRole === SyncLinkRoleEnum.HOME ? ['linkId', 'legCount'] : []),
        ...(UNMOVED_RECORD_TYPES.has(record.recordType) ? [] : [SYNC_MOVED_TO_FIELD, SYNC_MOVED_FROM_FIELD])
    ];

    return fields.filter(field => !(field in record.encryptedFields));
};
