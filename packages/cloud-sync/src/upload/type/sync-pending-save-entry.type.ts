import type { SyncPendingSaveDraftInterface } from '../interface/sync-pending-save-draft.interface';
import type { SyncUploadSaveInterface } from '../interface/sync-upload-save.interface';

export type SyncPendingSaveEntryType =
    | { readonly kind: 'tombstone'; readonly save: SyncUploadSaveInterface }
    | SyncPendingSaveDraftInterface;
