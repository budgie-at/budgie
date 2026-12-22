import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { buildCloudSyncKey } from '../../engine/utils/build-cloud-sync-key.util';

import type { SyncRecordInterface } from '../../mapping/interface/sync-record.interface';
import type { SyncPendingMetadataInterface } from '../interface/sync-pending-metadata.interface';

const storedRecordSchema = Schema.fromJsonString(
    Schema.Struct({
        encryptedFields: Schema.Struct({
            consolidationParentTransactionSyncId: Schema.String,
            entries: Schema.optionalKey(Schema.String)
        })
    })
);

export const keepWaitingParent = (
    record: SyncRecordInterface,
    changedColumns: readonly string[],
    { storedByKey, waitingMerges }: SyncPendingMetadataInterface
): SyncRecordInterface => {
    const { entries, ...fields } = record.encryptedFields;
    const storedRecord = storedByKey.get(buildCloudSyncKey(record.zone, record.recordName));
    const stored = Option.getOrNull(Schema.decodeUnknownOption(storedRecordSchema)(storedRecord?.payload))?.encryptedFields;

    if (
        !isDefined(stored) ||
        !waitingMerges.has(stored.consolidationParentTransactionSyncId) ||
        isDefined(fields['deletedAt']) ||
        isDefined(fields['consolidationParentTransactionSyncId']) ||
        changedColumns.includes('consolidation_parent_transaction_id')
    ) {
        return record;
    }

    const isEntriesKept = (stored.entries ?? '[]') !== '[]' || changedColumns.includes('transaction_entries');

    return {
        ...record,
        encryptedFields: {
            ...fields,
            ...(isEntriesKept && isDefined(entries) && { entries }),
            consolidationParentTransactionSyncId: stored.consolidationParentTransactionSyncId
        }
    };
};
