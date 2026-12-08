import { Text } from 'react-native';

import { cn } from '../../../@generic/utils/cn.util';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

interface Props {
    readonly text: string;
    readonly position?: 'left' | 'right';
}

export const FinanceChatBubbleText = ({ text, position }: Props) => {
    const textClassName = position === 'right' ? 'leading-[22px]' : 'leading-[24px] tabular-nums';

    return (
        <Text
            className={cn('text-primary text-[16px]', textClassName)}
            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
            selectable
        >
            {text}
        </Text>
    );
};
