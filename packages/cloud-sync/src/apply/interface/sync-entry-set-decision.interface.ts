import type { SyncEntrySetDecisionEnum } from '../enum/sync-entry-set-decision.enum';
import type { SyncCellType } from '../type/sync-cell.type';

export interface SyncEntrySetDecisionInterface {
    readonly decision: SyncEntrySetDecisionEnum;
    readonly category: Readonly<Record<string, SyncCellType>> | null;
}
