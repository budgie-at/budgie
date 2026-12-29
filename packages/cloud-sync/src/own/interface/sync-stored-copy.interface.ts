import type { SYNC_COPY_SCHEMA } from '../constant/sync-doc-schema.constant';

export interface SyncStoredCopyInterface {
    readonly name: string;
    readonly recordType: string;
    readonly copy: typeof SYNC_COPY_SCHEMA.Type;
    readonly tag: string | null;
}
