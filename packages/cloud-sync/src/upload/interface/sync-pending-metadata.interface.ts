import type { SyncRecordEntityTable } from '@budgie/contracts';

export interface SyncPendingMetadataInterface {
    readonly householdOwnerIds: ReadonlyMap<string, string | null>;
    readonly storedByKey: ReadonlyMap<string, typeof SyncRecordEntityTable.$inferSelect>;
    readonly waitingMerges: ReadonlySet<string>;
    readonly legsBySyncId: ReadonlyMap<string, readonly (typeof SyncRecordEntityTable.$inferSelect)[]>;
}
