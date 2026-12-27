import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';

export interface ChildSyncContextInterface {
    readonly resolutions: SyncResolutionsType;
    readonly unitIds: Map<string, number>;
    readonly baseRows: ReadonlyMap<string, SyncRowInterface>;
    readonly baseEntries: readonly SyncRowInterface[] | null;
    readonly isUploaded: boolean;
    readonly isHalfReturning: boolean;
    readonly isLocalHalf: boolean;
    readonly isGated: boolean;
    readonly isMoved: boolean;
    readonly isParentTimingUnchanged: boolean;
}
