import { AiLanguageModelEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE } from '../../constant/finance-chat-text.constant';
import { useIsLatestFinanceChatMessage } from '../../hook/use-is-latest-finance-chat-message.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatSwitchModelButton } from '../finance-chat-switch-model-button/finance-chat-switch-model-button';

interface Props {
    readonly id: string;
}

export const FinanceChatUnsupportedLanguageRow = ({ id }: Props) => {
    const { t } = useLingui();
    const isLatest = useIsLatestFinanceChatMessage(id);

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.UnsupportedLanguageRow}>
            <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t(FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE)}
            </Text>
            {isLatest ? (
                <View className="items-start">
                    <FinanceChatSwitchModelButton
                        model={AiLanguageModelEnum.QWEN_1_7B}
                        label={t`Switch to Budgie Lite`}
                        variant="cta"
                        testID={FinanceChatSelector.SwitchToLiteButton}
                    />
                </View>
            ) : null}
        </FinanceChatAssistantBubble>
    );
};
