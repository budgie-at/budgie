import { useLingui } from '@lingui/react/macro';
import { ActivityIndicator, Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FINANCE_CHAT_TOOL_PROGRESS } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { FinanceChatToolEnum } from '@budgie/ai';

interface Props {
    readonly tool: FinanceChatToolEnum;
}

export const FinanceChatToolProgressRow = ({ tool }: Props) => {
    const { t } = useLingui();
    const label = t(FINANCE_CHAT_TOOL_PROGRESS[tool]);

    return (
        <View
            accessible
            accessibilityLiveRegion="polite"
            accessibilityLabel={label}
            className="flex-row items-center gap-x-[8px] px-5xl py-[10px]"
            testID={FinanceChatSelector.ToolProgress}
        >
            <ActivityIndicator size="small" />
            <Text className="text-secondary-foreground text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {label}
            </Text>
        </View>
    );
};
