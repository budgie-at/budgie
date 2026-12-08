import { AiModelUnavailableReasonEnum } from '@budgie/contracts';

import { AppleUnavailableReasonEnum } from '../../../modules/apple-foundation-models/src/apple-unavailable-reason.enum';

export const APPLE_UNAVAILABLE_REASON_MAP = {
    [AppleUnavailableReasonEnum.OS_TOO_OLD]: AiModelUnavailableReasonEnum.OS_TOO_OLD,
    [AppleUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE]: AiModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE,
    [AppleUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED]: AiModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED,
    [AppleUnavailableReasonEnum.MODEL_NOT_READY]: AiModelUnavailableReasonEnum.MODEL_NOT_READY,
    [AppleUnavailableReasonEnum.PLATFORM]: AiModelUnavailableReasonEnum.PLATFORM,
    [AppleUnavailableReasonEnum.UNKNOWN]: AiModelUnavailableReasonEnum.MODEL_NOT_READY
} as const satisfies Record<AppleUnavailableReasonEnum, AiModelUnavailableReasonEnum>;
