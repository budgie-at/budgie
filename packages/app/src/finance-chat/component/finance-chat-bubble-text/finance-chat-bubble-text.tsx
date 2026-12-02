import { Text } from 'react-native';

import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly text: string;
    readonly position?: 'left' | 'right';
}

export const FinanceChatBubbleText = ({ text, position }: Props) => {
    const colorClassName = position === 'right' ? 'text-primary-reverse' : 'text-primary';

    return (
        <Text className={cn('text-[16px] leading-[20px]', colorClassName)} maxFontSizeMultiplier={ROW_MAX_FONT_SIZE_MULTIPLIER} selectable>
            {text}
        </Text>
    );
};
