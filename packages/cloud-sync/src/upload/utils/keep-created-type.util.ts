import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { buildCloudSyncKey } from '../../engine/utils/build-cloud-sync-key.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';

import type { SyncRecordInterface } from '../../mapping/interface/sync-record.interface';
import type { SyncPendingMetadataInterface } from '../interface/sync-pending-metadata.interface';

const decodeCreatedAsTransaction = Schema.decodeUnknownOption(
    Schema.fromJsonString(Schema.Struct({ recordType: Schema.Literal(SyncRecordTypeEnum.TRANSACTION) }))
);

export const keepCreatedType = (
    record: SyncRecordInterface,
    { storedByKey }: Pick<SyncPendingMetadataInterface, 'storedByKey'>
): SyncRecordInterface => {
    const stored = storedByKey.get(buildCloudSyncKey(record.zone, record.recordName));

    return record.recordType === SyncRecordTypeEnum.TRANSACTION_LEG && Option.isSome(decodeCreatedAsTransaction(stored?.payload))
        ? {
              ...record,
              recordType: SyncRecordTypeEnum.TRANSACTION,
              encryptedFields: { ...SYNC_RECORD_DEFINITIONS[SyncRecordTypeEnum.TRANSACTION_LEG].parentDefaults, ...record.encryptedFields }
          }
        : record;
};
