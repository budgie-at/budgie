import { logAndContinue } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatConversationService } from '../../service/finance-chat-conversation.service';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';

export const FinanceChatUnsupportedLanguageRow = () => {
    const { t } = useLingui();

    const handleSwitch = () => {
        appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, service => service.switchToLiteAndRetry())));
    };

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.UnsupportedLanguageRow}>
            <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>The current model doesn’t support this language. Budgie Lite does.</Trans>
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
