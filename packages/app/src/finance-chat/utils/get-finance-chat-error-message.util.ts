import { AiLanguageModelEnum } from '@budgie/contracts';
import { FinanceChatFailureEnum, FinanceChatMessageKindEnum } from '@budgie/finance-chat';

import { FINANCE_CHAT_FAILURE_MESSAGE, FINANCE_CHAT_LITE_TIMEOUT_MESSAGE } from '../constant/finance-chat-text.constant';

import type { FinanceChatMessage } from '@budgie/finance-chat';
import type { MessageDescriptor } from '@lingui/core';

export const getFinanceChatErrorMessage = ({
    failure,
    model
}: Extract<FinanceChatMessage, { kind: FinanceChatMessageKindEnum.ERROR }>): MessageDescriptor =>
    failure === FinanceChatFailureEnum.TIMEOUT && model === AiLanguageModelEnum.QWEN_1_7B
        ? FINANCE_CHAT_LITE_TIMEOUT_MESSAGE
        : FINANCE_CHAT_FAILURE_MESSAGE[failure];
