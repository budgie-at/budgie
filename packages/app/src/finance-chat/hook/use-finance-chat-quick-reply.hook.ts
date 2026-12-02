import { AiLanguageModelEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { isEnumValue } from '../../@generic/type-guard/is-enum-value.type-guard';
import { FinanceChatQuickReplyEnum } from '../enum/finance-chat-quick-reply.enum';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';

import { useSwitchFinanceChatModel } from './use-switch-finance-chat-model.hook';

import type { Reply } from 'react-native-gifted-chat';

export const useFinanceChatQuickReply = (): ((replies: Reply[]) => void) => {
    const switchModel = useSwitchFinanceChatModel();

    return replies => {
        const [reply] = replies;

        if (!isDefined(reply)) {
            return;
        }

        const { value } = reply;

        if (!isEnumValue(value, FinanceChatQuickReplyEnum)) {
            runFinanceChatConversation(service => service.ask(value));

            return;
        }

        switch (value) {
            case FinanceChatQuickReplyEnum.RETRY: {
                runFinanceChatConversation(service => service.retry());

                return;
            }
            case FinanceChatQuickReplyEnum.NEW_CHAT: {
                runFinanceChatConversation(service => service.reset);

                return;
            }
            case FinanceChatQuickReplyEnum.SWITCH_TO_APPLE_FOUNDATION: {
                switchModel(AiLanguageModelEnum.APPLE_FOUNDATION);

                return;
            }
            case FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B:
            default: {
                switchModel(AiLanguageModelEnum.QWEN_1_7B);
            }
        }
    };
};
