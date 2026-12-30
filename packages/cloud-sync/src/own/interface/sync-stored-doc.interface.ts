import type { SyncDocType } from '../type/sync-doc.type';

export interface SyncStoredDocInterface {
    readonly syncId: string;
    readonly recordType: string;
    readonly doc: SyncDocType;
    readonly tag: string | null;
}
