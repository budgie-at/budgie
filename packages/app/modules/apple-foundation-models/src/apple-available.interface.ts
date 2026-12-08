import type { AppleAvailabilityStatusEnum } from './apple-availability-status.enum';

export interface AppleAvailableInterface {
    readonly status: AppleAvailabilityStatusEnum.AVAILABLE;
    readonly contextSize: number;
}
