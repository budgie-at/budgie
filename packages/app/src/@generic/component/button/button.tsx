import { UserIconNameEnum } from '@budgie/contracts';
import { cva } from 'class-variance-authority';
import { ClassValue } from 'cn';
import { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { isDefined, isNotEmptyString, isString } from '@rnw-community/shared';

import { BACKGROUND_COLOR_PALETTE } from '../../constant/background-color-palette.constant';
import { FOREGROUND_COLOR_PALETTE } from '../../constant/foreground-color-palette.constant';
import { BUTTON_PRESSED_SCALE } from '../../constant/motion.constant';
import { HapticPressFeedbackEnum } from '../../enum/haptic-press-feedback.enum';
import { TestIDPartEnum } from '../../enum/test-id-part.enum';
import { ColorPaletteVariant } from '../../type/color-palette-variant.type';
import { cn } from '../../utils/cn.util';
import { testID as testIDProps } from '../../utils/test-id.util';
import { HapticPressable } from '../haptic-pressable/haptic-pressable';
import { Icon } from '../icon/icon';
import { LoadingContent } from '../loading-content/loading-content';

type ButtonSizeType = 'sm' | 'md' | 'lg';

interface Props extends ComponentProps<typeof HapticPressable> {
    readonly content?: ReactNode;
    readonly leftIcon?: UserIconNameEnum;
    readonly rightIcon?: UserIconNameEnum;
    readonly size?: ButtonSizeType;
    readonly variant?: ColorPaletteVariant;
    readonly isLoading?: boolean;
    readonly maxFontSizeMultiplier?: number;
}

const buttonVariants = cva<{
    variant: Record<ColorPaletteVariant, ClassValue>;
    size: Record<ButtonSizeType, ClassValue>;
    disabled: Record<'true', ClassValue>;
}>('relative flex-row items-center gap-x-xl justify-center border', {
    variants: {
        disabled: { true: 'opacity-50' },
        variant: BACKGROUND_COLOR_PALETTE,
        size: {
            sm: 'rounded-2xl p-2xl',
            md: 'rounded-3xl p-3xl',
            lg: 'min-h-14 flex-col rounded-[28px] px-3xl py-md'
        }
    }
});

const textVariants = cva<{
    size: Partial<Record<ButtonSizeType, ClassValue>>;
    variant: Record<ColorPaletteVariant, ClassValue>;
}>('', {
    variants: {
        size: {
            lg: 'shrink text-center font-semibold text-lg'
        },
        variant: FOREGROUND_COLOR_PALETTE
    }
});

const PRESS_FEEDBACK: Partial<Record<ColorPaletteVariant, HapticPressFeedbackEnum>> = {
    primary: HapticPressFeedbackEnum.COMMIT,
    cta: HapticPressFeedbackEnum.COMMIT,
    positive: HapticPressFeedbackEnum.COMMIT,
    destructive: HapticPressFeedbackEnum.DESTRUCTIVE
};

export const Button = (props: Props) => {
    const {
        content,
        className,
        onPress,
        disabled,
        leftIcon,
        rightIcon,
        variant = 'ghost',
        size = 'md',
        isLoading = false,
        maxFontSizeMultiplier,
        testID,
        accessibilityLabel,
        accessibilityState,
        accessibilityRole = 'button',
        ...rest
    } = props;

    const isDisabled = disabled || isLoading;
    const resolvedAccessibilityLabel = accessibilityLabel ?? (isString(content) ? content : testID);
    const hasTestID = isNotEmptyString(testID);
    const resolvedAccessibilityState = { ...accessibilityState, disabled: isDisabled, busy: isLoading };

    return (
        <HapticPressable
            pressedScale={BUTTON_PRESSED_SCALE}
            onPress={onPress}
            pressFeedback={PRESS_FEEDBACK[variant] ?? HapticPressFeedbackEnum.IMPACT}
            disabled={isDisabled}
            className={cn(buttonVariants({ disabled: isDisabled, size, variant }), className)}
            testID={testID}
            collapsable={false}
            nativeID={testID}
            accessible
            accessibilityLabel={resolvedAccessibilityLabel}
            accessibilityRole={accessibilityRole}
            accessibilityState={resolvedAccessibilityState}
            {...rest}
        >
            {hasTestID ? <View collapsable={false} nativeID={testID} style={StyleSheet.absoluteFill} testID={testID} /> : null}
            <LoadingContent isLoading={isLoading} className="flex-row items-center gap-x-xl">
                <>
                    {isNotEmptyString(leftIcon) ? <Icon className={textVariants({ variant })} size={16} icon={leftIcon} /> : null}

                    {isDefined(content) && (
                        <Text
                            className={textVariants({ size, variant })}
                            maxFontSizeMultiplier={maxFontSizeMultiplier}
                            {...testIDProps(testID, TestIDPartEnum.LABEL)}
                        >
                            {content}
                        </Text>
                    )}

                    {isNotEmptyString(rightIcon) ? <Icon className={textVariants({ variant })} size={16} icon={rightIcon} /> : null}
                </>
            </LoadingContent>
        </HapticPressable>
    );
};
