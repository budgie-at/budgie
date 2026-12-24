import type { AiLanguageModelEnum } from '@budgie/contracts';
import type { MessageDescriptor } from '@lingui/core';

export interface FinanceGiftedContextInterface {
    readonly translate: (descriptor: MessageDescriptor) => string;
    readonly model: AiLanguageModelEnum;
    readonly isModelUsable: (model: AiLanguageModelEnum) => boolean;
    readonly isReady: boolean;
    readonly isAnswering: boolean;
}
