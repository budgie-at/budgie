import { FinanceChatModelEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { FINANCE_CHAT_LITE_LANGUAGE_MESSAGE, FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE } from '../../constant/finance-chat-text.constant';
import { useIsLatestFinanceChatMessage } from '../../hook/use-is-latest-finance-chat-message.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatSwitchModelButton } from '../finance-chat-switch-model-button/finance-chat-switch-model-button';

interface Props {
    readonly id: string;
    readonly model: FinanceChatModelEnum;
}

export const FinanceChatUnsupportedLanguageRow = ({ id, model }: Props) => {
    const { t } = useLingui();
    const isLatest = useIsLatestFinanceChatMessage(id);
    const hasFailedOnLite = model === FinanceChatModelEnum.QWEN_1_7B;
    const message = hasFailedOnLite ? FINANCE_CHAT_LITE_LANGUAGE_MESSAGE : FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE;

    const handleRetry = () => {
        runFinanceChatConversation(service => service.retry());
    };

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.UnsupportedLanguageRow}>
            <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t(message)}
            </Text>
            {isLatest ? (
                <View className="items-start">
                    {hasFailedOnLite ? (
                        <SettingsPillButton
                            label={t`Try again`}
                            variant="secondary"
                            size="sm"
                            onPress={handleRetry}
                            testID={FinanceChatSelector.RetryButton}
                        />
                    ) : (
                        <FinanceChatSwitchModelButton
                            model={FinanceChatModelEnum.QWEN_1_7B}
                            label={t`Switch to Budgie Lite`}
                            variant="cta"
                            testID={FinanceChatSelector.SwitchToLiteButton}
                        />
                    )}
                </View>
            ) : null}
        </FinanceChatAssistantBubble>
    );
};
