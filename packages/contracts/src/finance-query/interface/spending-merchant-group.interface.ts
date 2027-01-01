import type { SpendingGroupInterface } from './spending-group.interface';

export interface SpendingMerchantGroupInterface extends SpendingGroupInterface {
    readonly isValued: boolean;
}
