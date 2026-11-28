import { Text } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly text: string;
    readonly className?: string;
}

export const FinanceChatBubbleText = ({ text, className }: Props) => {
    const isProtected = useIsAmountProtected();
    const visibleText = isProtected ? PROTECTED_CAPTION_PLACEHOLDER : text;

    return (
        <Text
            className={cn('text-[16px] leading-[22px]', className)}
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            selectable={!isProtected}
        >
            {visibleText}
        </Text>
    );
};
