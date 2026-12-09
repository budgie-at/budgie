import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { PROTECTED_AMOUNT_CLASSNAME } from '../../../@generic/constant/protected-amount-class-name.constant';
import { PROTECTED_HERO_PLACEHOLDER } from '../../../@generic/constant/protected-hero-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly valueLabel: string;
    readonly testID: string;
}

export const NetWorthCollapsedValue = ({ valueLabel, testID }: Props) => {
    const isAmountProtected = useIsAmountProtected();

    const toneClassName = isAmountProtected ? PROTECTED_AMOUNT_CLASSNAME : 'text-primary';

    return (
        <ProtectedText
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className={cn('text-[17px] font-semibold tracking-tight tabular-nums', toneClassName)}
            placeholderText={PROTECTED_HERO_PLACEHOLDER}
            testID={testID}
        >
            {valueLabel}
        </ProtectedText>
    );
};
