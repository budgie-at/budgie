import { UserIconNameEnum, convertFromMicroUnits } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { PROTECTED_AMOUNT_PLACEHOLDER } from '../../../@generic/constant/protected-amount-placeholder.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { useFormatDigits } from '../../../i18n/hook/use-format-digits.hook';
import { RUNWAY_MINIMUM_MONTHS } from '../../constant/runway-minimum-months.constant';
import { RunwaySelector } from '../../runway.selector';
import { splitRunwayDuration } from '../../utils/split-runway-duration.util';

import type { RunwayComputationInterface } from '../../interface/runway-computation.interface';

interface Props {
    readonly computation: Pick<RunwayComputationInterface, 'monthsUsed' | 'net' | 'runwayMonths' | 'isPositive'>;
    readonly currencySymbol: string;
    readonly isAmountProtected: boolean;
}

const BASE_PILL_CLASSNAME = 'min-h-[28px] flex-row items-center gap-x-xs rounded-full px-md py-xs';
const GROWING_VARIANT = {
    pillClassName: `${BASE_PILL_CLASSNAME} bg-positive-background`,
    labelClassName: 'text-positive-foreground',
    icon: UserIconNameEnum.TrendingUp
} as const;
const BURNING_VARIANT = {
    pillClassName: `${BASE_PILL_CLASSNAME} bg-dark-warning-background`,
    labelClassName: 'text-dark-warning-foreground',
    icon: UserIconNameEnum.TrendingDown
} as const;
const ICON_SIZE = 14;

export const RunwayPill = ({ computation, currencySymbol, isAmountProtected }: Props) => {
    const { t } = useLingui();
    const formatDigits = useFormatDigits(0);

    if (computation.monthsUsed < RUNWAY_MINIMUM_MONTHS) {
        return null;
    }

    const handlePress = () => void router.push('/analytics?tab=runway');
    const formattedNet = formatDigits(convertFromMicroUnits(computation.net), currencySymbol);
    const { isInYears, value: duration } = splitRunwayDuration(computation.runwayMonths ?? 0);
    const durationLabel = isInYears ? t`Over ${duration} yr left` : t`≈ ${duration} mo`;
    const label = computation.isPositive ? t`+${formattedNet} / mo` : durationLabel;
    const displayLabel = isAmountProtected ? PROTECTED_AMOUNT_PLACEHOLDER : label;
    const { pillClassName, labelClassName, icon } = computation.isPositive ? GROWING_VARIANT : BURNING_VARIANT;
    const accessibilityLabel = isAmountProtected ? t`Runway` : label;

    return (
        <HapticPressable
            testID={RunwaySelector.Pill}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={handlePress}
            className={pillClassName}
        >
            <Icon icon={icon} size={ICON_SIZE} className={labelClassName} />
            <Text
                maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                className={cn('text-[13px] font-medium tabular-nums', labelClassName)}
            >
                {displayLabel}
            </Text>
        </HapticPressable>
    );
};
