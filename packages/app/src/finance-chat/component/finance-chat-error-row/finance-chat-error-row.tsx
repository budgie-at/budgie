import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { FINANCE_CHAT_FAILURE_MESSAGE } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';

import type { FinanceChatFailureEnum } from '../../enum/finance-chat-failure.enum';

interface Props {
    readonly failure: FinanceChatFailureEnum;
}

export const FinanceChatErrorRow = ({ failure }: Props) => {
    const { t } = useLingui();

    const handleRetry = () => {
        runFinanceChatConversation(service => service.retry());
    };

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.ErrorRow}>
            <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t(FINANCE_CHAT_FAILURE_MESSAGE[failure])}
            </Text>
            <View className="items-start">
                <SettingsPillButton
                    label={t`Try again`}
                    variant="secondary"
                    size="sm"
                    onPress={handleRetry}
                    testID={FinanceChatSelector.RetryButton}
                />
            </View>
        </FinanceChatAssistantBubble>
    );
};
