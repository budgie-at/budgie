import { AiLanguageModelEnum } from '@budgie/contracts';
import { Keyboard } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { isEnumValue } from '../../@generic/type-guard/is-enum-value.type-guard';
import { FinanceChatQuickReplyEnum } from '../enum/finance-chat-quick-reply.enum';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';

import { useSwitchFinanceChatModel } from './use-switch-finance-chat-model.hook';

import type { Reply } from 'react-native-gifted-chat';

export const useFinanceChatQuickReply = (): ((replies: Reply[]) => void) => {
    const switchModel = useSwitchFinanceChatModel();
    const actions: Record<FinanceChatQuickReplyEnum, () => void> = {
        [FinanceChatQuickReplyEnum.RETRY]: () => void runFinanceChatConversation(service => service.retry()),
        [FinanceChatQuickReplyEnum.NEW_CHAT]: () => void runFinanceChatConversation(service => service.reset),
        [FinanceChatQuickReplyEnum.SWITCH_TO_APPLE_FOUNDATION]: () => void switchModel(AiLanguageModelEnum.APPLE_FOUNDATION),
        [FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B]: () => void switchModel(AiLanguageModelEnum.QWEN_1_7B)
    };

    return ([reply]) => {
        if (!isDefined(reply)) {
            return;
        }

        Keyboard.dismiss();

        if (isEnumValue(reply.value, FinanceChatQuickReplyEnum)) {
            actions[reply.value]();

            return;
        }

        runFinanceChatConversation(service => service.ask(reply.value));
    };
};
