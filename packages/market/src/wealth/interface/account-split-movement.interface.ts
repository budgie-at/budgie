import type { SplitMovementInterface } from './split-movement.interface';

export interface AccountSplitMovementInterface extends SplitMovementInterface {
    readonly accountId: number;
    readonly syncId: string | null;
}
