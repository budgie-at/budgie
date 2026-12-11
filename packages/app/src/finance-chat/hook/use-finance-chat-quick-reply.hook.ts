import { AiLanguageModelEnum, logAndContinue, UiThemeService } from '@budgie/contracts';
import { FinanceChatConversationService } from '@budgie/finance-chat';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Keyboard } from 'react-native';
import Toast from 'react-native-toast-message';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { isEnumValue } from '../../@generic/type-guard/is-enum-value.type-guard';
import { FinanceChatQuickReplyEnum } from '../enum/finance-chat-quick-reply.enum';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';

import { useSwitchFinanceChatModel } from './use-switch-finance-chat-model.hook';

import type { Reply } from 'react-native-gifted-chat';

const undoFinanceChatTheme = (onStale: () => void) => {
    appRuntime.runFork(
        logAndContinue(
            Effect.flatMap(FinanceChatConversationService, conversation => conversation.takeThemeUndo).pipe(
                Effect.flatMap(undo =>
                    isDefined(undo)
                        ? Effect.flatMap(UiThemeService, themeService => themeService.restore(undo)).pipe(
                              Effect.tap(restored => (restored ? Effect.void : Effect.sync(onStale)))
                          )
                        : Effect.void
                )
            )
        )
    );
};

export const useFinanceChatQuickReply = (): ((replies: Reply[]) => void) => {
    const switchModel = useSwitchFinanceChatModel();
    const { t } = useLingui();
    const actions: Record<FinanceChatQuickReplyEnum, () => void> = {
        [FinanceChatQuickReplyEnum.RETRY]: () => void runFinanceChatConversation(service => service.retry()),
        [FinanceChatQuickReplyEnum.NEW_CHAT]: () => void runFinanceChatConversation(service => service.reset),
        [FinanceChatQuickReplyEnum.SWITCH_TO_APPLE_FOUNDATION]: () => void switchModel(AiLanguageModelEnum.APPLE_FOUNDATION),
        [FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B]: () => void switchModel(AiLanguageModelEnum.QWEN_1_7B),
        [FinanceChatQuickReplyEnum.UNDO_THEME]: () => {
            undoFinanceChatTheme(() => {
                Toast.show({ type: 'info', text1: t`Theme changed since then; nothing to undo` });
            });
        }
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
