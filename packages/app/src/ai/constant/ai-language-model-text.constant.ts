import { AiLanguageModelEnum, AiModelUnavailableReasonEnum } from '@budgie/contracts';
import { msg } from '@lingui/core/macro';

import type { MessageDescriptor } from '@lingui/core';

export const AI_LANGUAGE_MODEL_NAME: Record<AiLanguageModelEnum, MessageDescriptor> = {
    [AiLanguageModelEnum.APPLE_FOUNDATION]: msg`Apple Intelligence`,
    [AiLanguageModelEnum.QWEN_1_7B]: msg`Budgie Lite`
};

export const AI_LANGUAGE_MODEL_UNAVAILABLE_REASON: Record<AiModelUnavailableReasonEnum, MessageDescriptor> = {
    [AiModelUnavailableReasonEnum.OS_TOO_OLD]: msg`Needs a newer version of iOS`,
    [AiModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE]: msg`Not supported on this iPhone`,
    [AiModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED]: msg`Turned off in iPhone Settings`,
    [AiModelUnavailableReasonEnum.MODEL_NOT_READY]: msg`Getting ready on this iPhone`,
    [AiModelUnavailableReasonEnum.MODEL_NOT_DOWNLOADED]: msg`Not downloaded yet`,
    [AiModelUnavailableReasonEnum.PLATFORM]: msg`Not available on this device`
};

export const AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON: MessageDescriptor = msg`Not available in your language`;
