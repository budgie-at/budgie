import { Trans } from '@lingui/react/macro';
import { ActivityIndicator, Text, View } from 'react-native';

import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelLoadingStatus = () => (
    <View
        className="min-h-[36px] flex-row items-center gap-x-[10px] px-5xl pt-[8px]"
        accessibilityLiveRegion="polite"
        testID={FinanceChatSelector.ModelLoadingStatus}
    >
        <ActivityIndicator size="small" />
        <Text className="text-secondary-foreground shrink text-[13px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
            <Trans>Getting Budgie Lite ready…</Trans>
        </Text>
    </View>
);
