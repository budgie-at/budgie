import type { AccountSplitMovementInterface } from './account-split-movement.interface';
import type { InstrumentMarketEventEntityInterface } from '@budgie/contracts';

export interface AccountSplitHoldingInterface {
    readonly accountId: number;
    readonly splits: readonly InstrumentMarketEventEntityInterface[];
    readonly movements: readonly AccountSplitMovementInterface[];
    readonly coveredUntil: string | null;
}
