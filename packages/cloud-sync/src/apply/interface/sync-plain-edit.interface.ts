import type { SyncPlainEditRowInterface } from './sync-plain-edit-row.interface';
import type { SyncUnitOutcomeInterface } from './sync-unit-outcome.interface';

export interface SyncPlainEditInterface {
    readonly rows: readonly SyncPlainEditRowInterface[];
    readonly outcome: SyncUnitOutcomeInterface;
}
