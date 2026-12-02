import type { AppleAvailabilityStatusEnum } from './apple-availability-status.enum';
import type { AppleUnavailableReasonEnum } from './apple-unavailable-reason.enum';

export interface AppleUnavailableInterface {
    readonly status: AppleAvailabilityStatusEnum.UNAVAILABLE;
    readonly reason: AppleUnavailableReasonEnum;
}
