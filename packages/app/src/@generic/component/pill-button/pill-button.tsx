import { cva } from 'class-variance-authority';
import { Text } from 'react-native';

import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../constant/max-chrome-font-size-multiplier.constant';
import { BUTTON_PRESSED_SCALE } from '../../constant/motion.constant';
import { HapticPressFeedbackEnum } from '../../enum/haptic-press-feedback.enum';
import { HapticPressable } from '../haptic-pressable/haptic-pressable';
import { LoadingContent } from '../loading-content/loading-content';

type PillButtonVariant = 'primary' | 'tonal' | 'secondary' | 'quiet' | 'destructive';

interface Props {
    readonly label: string;
    readonly testID: string;
    readonly isLoading?: boolean;
    readonly isDisabled?: boolean;
    readonly variant?: PillButtonVariant;
    readonly accessibilityLabel?: string;
    readonly onPress: () => void;
}

const CONTINUOUS_CORNERS = { borderCurve: 'continuous' } as const;

const PILL_BUTTON_VARIANTS = {
    variant: { primary: '', tonal: '', secondary: '', quiet: '', destructive: '' },
    isDisabled: { true: '', false: '' }
} as const;

const containerVariants = cva('min-h-[52px] items-center justify-center rounded-xl px-5xl py-md active:opacity-80', {
    variants: PILL_BUTTON_VARIANTS,
    compoundVariants: [
        { variant: 'primary', isDisabled: false, className: 'bg-positive-action' },
        { variant: 'primary', isDisabled: true, className: 'bg-cta-disabled-background' },
        { variant: 'tonal', isDisabled: false, className: 'border border-positive-action bg-positive-action/30 dark:border-transparent' },
        {
            variant: 'tonal',
            isDisabled: true,
            className: 'border border-positive-action bg-positive-action/30 opacity-40 dark:border-transparent'
        },
        { variant: 'secondary', isDisabled: false, className: 'border border-primary/25 bg-grouped-surface-row' },
        { variant: 'secondary', isDisabled: true, className: 'border border-primary/25 bg-grouped-surface-row opacity-40' },
        { variant: 'quiet', isDisabled: false, className: 'border border-primary/15 bg-grouped-surface-row' },
        { variant: 'quiet', isDisabled: true, className: 'border border-primary/15 bg-grouped-surface-row opacity-40' },
        { variant: 'destructive', isDisabled: false, className: 'bg-destructive-action' },
        { variant: 'destructive', isDisabled: true, className: 'bg-destructive-action/40' }
    ]
});

const labelVariants = cva('text-center text-[17px] font-semibold', {
    variants: PILL_BUTTON_VARIANTS,
    compoundVariants: [
        { variant: 'primary', isDisabled: false, className: 'text-positive-action-foreground' },
        { variant: 'primary', isDisabled: true, className: 'text-secondary-foreground' },
        { variant: 'tonal', className: 'text-positive-tile-deep dark:text-positive-strong' },
        { variant: 'secondary', isDisabled: false, className: 'text-primary' },
        { variant: 'secondary', isDisabled: true, className: 'text-primary' },
        { variant: 'quiet', className: 'text-primary' },
        { variant: 'destructive', isDisabled: false, className: 'text-white' },
        { variant: 'destructive', isDisabled: true, className: 'text-primary/70' }
    ]
});

const PRESS_FEEDBACK: Record<PillButtonVariant, HapticPressFeedbackEnum> = {
    primary: HapticPressFeedbackEnum.COMMIT,
    tonal: HapticPressFeedbackEnum.COMMIT,
    secondary: HapticPressFeedbackEnum.SELECTION,
    quiet: HapticPressFeedbackEnum.SELECTION,
    destructive: HapticPressFeedbackEnum.DESTRUCTIVE
};

export const PillButton = ({
    label,
    testID,
    isLoading = false,
    isDisabled = false,
    variant = 'primary',
    accessibilityLabel = label,
    onPress
}: Props) => {
    const isInactive = isLoading || isDisabled;
    const accessibilityState = { busy: isLoading, disabled: isDisabled };
    const pressFeedback = PRESS_FEEDBACK[variant];

    return (
        <HapticPressable
            pressedScale={BUTTON_PRESSED_SCALE}
            onPress={onPress}
            disabled={isInactive}
            pressFeedback={pressFeedback}
            className={containerVariants({ variant, isDisabled })}
            style={CONTINUOUS_CORNERS}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={accessibilityState}
            testID={testID}
        >
            <LoadingContent isLoading={isLoading}>
                <Text maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER} className={labelVariants({ variant, isDisabled })}>
                    {label}
                </Text>
            </LoadingContent>
        </HapticPressable>
    );
};
