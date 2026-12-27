import { SYNC_DELETED_RECORD_TYPE } from '@budgie/contracts';

export const buildGoneRecordSql = (zone: string, syncId: string): string =>
    `(EXISTS (SELECT 1 FROM sync_record gone WHERE gone.sync_zone = ${zone} AND gone.sync_id = ${syncId}
            AND gone.record_type = '${SYNC_DELETED_RECORD_TYPE}')
        AND NOT EXISTS (SELECT 1 FROM sync_pending newer WHERE newer.sync_zone = ${zone} AND newer.sync_id = ${syncId}))`;
