import { AiLanguageModelEnum } from '@budgie/contracts';
import { ChatModelUnavailableReasonEnum } from '@budgie/finance-chat';
import { msg } from '@lingui/core/macro';

import type { MessageDescriptor } from '@lingui/core';

export const AI_LANGUAGE_MODEL_NAME: Record<AiLanguageModelEnum, MessageDescriptor> = {
    [AiLanguageModelEnum.APPLE_FOUNDATION]: msg`Apple Intelligence`,
    [AiLanguageModelEnum.QWEN_1_7B]: msg`Budgie Lite`
};

export const AI_LANGUAGE_MODEL_UNAVAILABLE_REASON: Record<ChatModelUnavailableReasonEnum, MessageDescriptor> = {
    [ChatModelUnavailableReasonEnum.OS_TOO_OLD]: msg`Needs a newer version of iOS`,
    [ChatModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE]: msg`This iPhone doesn’t support Apple Intelligence`,
    [ChatModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED]: msg`Turn on Apple Intelligence in Settings`,
    [ChatModelUnavailableReasonEnum.MODEL_NOT_READY]: msg`Apple Intelligence is still getting ready`,
    [ChatModelUnavailableReasonEnum.MODEL_NOT_DOWNLOADED]: msg`The model isn’t downloaded yet`,
    [ChatModelUnavailableReasonEnum.PLATFORM]: msg`Not available on this device`
};
