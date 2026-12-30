import type { SyncStoredDocInterface } from '../../own/interface/sync-stored-doc.interface';

export interface CloudSyncDownloadInterface {
    readonly zoneName: string;
    readonly records: Map<string, SyncStoredDocInterface>;
}
