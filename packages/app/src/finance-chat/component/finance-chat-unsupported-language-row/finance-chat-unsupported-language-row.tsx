import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';

export const FinanceChatUnsupportedLanguageRow = () => {
    const { t } = useLingui();

    const handleSwitch = () => {
        runFinanceChatConversation(service => service.switchToLiteAndRetry());
    };

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.UnsupportedLanguageRow}>
            <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t(FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE)}
            </Text>
            <View className="items-start">
                <SettingsPillButton
                    label={t`Switch to Budgie Lite`}
                    variant="cta"
                    size="sm"
                    onPress={handleSwitch}
                    testID={FinanceChatSelector.SwitchToLiteButton}
                />
            </View>
        </FinanceChatAssistantBubble>
    );
};
