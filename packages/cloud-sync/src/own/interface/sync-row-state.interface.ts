import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncMergeLinksInterface } from './sync-merge-links.interface';

export interface SyncRowStateInterface extends SyncMergeLinksInterface {
    readonly fields: EncodedSyncFieldsType;
    readonly isFold: boolean;
}
