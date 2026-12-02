import { ChatModelUnavailableReasonEnum } from '@budgie/finance-chat';

import { AppleUnavailableReasonEnum } from '../../../modules/apple-foundation-models/src/apple-unavailable-reason.enum';

export const APPLE_UNAVAILABLE_REASON_MAP = {
    [AppleUnavailableReasonEnum.OS_TOO_OLD]: ChatModelUnavailableReasonEnum.OS_TOO_OLD,
    [AppleUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE]: ChatModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE,
    [AppleUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED]: ChatModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED,
    [AppleUnavailableReasonEnum.MODEL_NOT_READY]: ChatModelUnavailableReasonEnum.MODEL_NOT_READY,
    [AppleUnavailableReasonEnum.PLATFORM]: ChatModelUnavailableReasonEnum.PLATFORM,
    [AppleUnavailableReasonEnum.UNKNOWN]: ChatModelUnavailableReasonEnum.MODEL_NOT_READY
} as const satisfies Record<AppleUnavailableReasonEnum, ChatModelUnavailableReasonEnum>;
