import { FinanceChatModelEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_FAILURE_MESSAGE, FINANCE_CHAT_MODEL_NAME } from '../../constant/finance-chat-text.constant';
import { FinanceChatFailureEnum } from '../../enum/finance-chat-failure.enum';
import { useIsLatestFinanceChatMessage } from '../../hook/use-is-latest-finance-chat-message.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatFollowUpSuggestions } from '../finance-chat-follow-up-suggestions/finance-chat-follow-up-suggestions';
import { FinanceChatSwitchModelButton } from '../finance-chat-switch-model-button/finance-chat-switch-model-button';

interface Props {
    readonly id: string;
    readonly failure: FinanceChatFailureEnum;
}

const MODEL_FAILURES = new Set([FinanceChatFailureEnum.TIMEOUT, FinanceChatFailureEnum.MODEL_UNAVAILABLE, FinanceChatFailureEnum.UNKNOWN]);

const NOT_RETRYABLE_FAILURES = new Set([FinanceChatFailureEnum.GUARDRAIL, FinanceChatFailureEnum.CONTEXT_EXCEEDED]);

export const FinanceChatErrorRow = ({ id, failure }: Props) => {
    const { t } = useLingui();
    const isLatest = useIsLatestFinanceChatMessage(id);
    const model = useSetting('financeChatModel');
    const otherModel =
        model === FinanceChatModelEnum.APPLE_FOUNDATION ? FinanceChatModelEnum.QWEN_1_7B : FinanceChatModelEnum.APPLE_FOUNDATION;
    const otherModelName = t(FINANCE_CHAT_MODEL_NAME[otherModel]);
    const canRetry = !NOT_RETRYABLE_FAILURES.has(failure);
    const hasSuggestions = failure === FinanceChatFailureEnum.GUARDRAIL;
    const isLiteStopped = failure === FinanceChatFailureEnum.STOPPED && model === FinanceChatModelEnum.QWEN_1_7B;
    const canSwitch = MODEL_FAILURES.has(failure) || isLiteStopped;
    const canStartOver = failure === FinanceChatFailureEnum.CONTEXT_EXCEEDED;

    const handleRetry = () => {
        runFinanceChatConversation(service => service.retry());
    };

    const handleStartOver = () => {
        runFinanceChatConversation(service => service.reset);
    };

    return (
        <View>
            <FinanceChatAssistantBubble testID={FinanceChatSelector.ErrorRow}>
                <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {t(FINANCE_CHAT_FAILURE_MESSAGE[failure])}
                </Text>
                {isLatest ? (
                    <View className="flex-row flex-wrap items-start gap-[8px]">
                        {canRetry ? (
                            <SettingsPillButton
                                label={t`Try again`}
                                variant="secondary"
                                size="sm"
                                onPress={handleRetry}
                                testID={FinanceChatSelector.RetryButton}
                            />
                        ) : null}
                        {canSwitch ? (
                            <FinanceChatSwitchModelButton
                                model={otherModel}
                                label={t`Switch to ${otherModelName}`}
                                variant="secondary"
                                testID={FinanceChatSelector.SwitchModelButton}
                            />
                        ) : null}
                        {canStartOver ? (
                            <SettingsPillButton
                                label={t`New chat`}
                                variant="secondary"
                                size="sm"
                                onPress={handleStartOver}
                                testID={FinanceChatSelector.StartOverButton}
                            />
                        ) : null}
                    </View>
                ) : null}
            </FinanceChatAssistantBubble>
            {hasSuggestions ? <FinanceChatFollowUpSuggestions id={id} /> : null}
        </View>
    );
};
