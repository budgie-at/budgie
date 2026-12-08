import { Text } from 'react-native';

import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

interface Props {
    readonly text: string;
}

export const FinanceChatStatusText = ({ text }: Props) => (
    <Text className="text-secondary-foreground text-[15px] leading-[20px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
        {text}
    </Text>
);
