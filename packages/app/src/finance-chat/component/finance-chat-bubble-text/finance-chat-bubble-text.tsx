import { Text } from 'react-native';

import { cn } from '../../../@generic/utils/cn.util';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

interface Props {
    readonly text: string;
    readonly position?: 'left' | 'right';
}

const LEADING_SIGN = /(^|\s)([+−-])(?=\S)/gu;
const SIGN_WITH_WORD_JOINER = '$1$2\u2060';

export const FinanceChatBubbleText = ({ text, position }: Props) => {
    const isQuestion = position === 'right';
    const textClassName = isQuestion ? 'leading-[22px]' : 'leading-[24px] tabular-nums';
    const displayedText = isQuestion ? text : text.replaceAll(LEADING_SIGN, SIGN_WITH_WORD_JOINER);

    return (
        <Text
            className={cn('text-primary text-[16px]', textClassName)}
            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
            accessibilityLabel={text}
            selectable
        >
            {displayedText}
        </Text>
    );
};
