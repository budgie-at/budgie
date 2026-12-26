import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/yield-row-max-font-size-multiplier.constant';

import type { ReactNode } from 'react';

interface Props {
    readonly left?: ReactNode;
    readonly title: string;
    readonly subtitle?: string;
    readonly trailing?: ReactNode;
    readonly accessibilityLabel: string;
    readonly onPress: (() => void) | null;
    readonly testID: string;
    readonly className?: string;
}

const TITLE_LINES = 2;
const ACCESSIBILITY_SUBTITLE_LINES = 3;

export const YieldRow = ({ left, title, subtitle, trailing, accessibilityLabel, onPress, testID, className }: Props) => {
    const isPressable = isDefined(onPress);
    const isAccessibilityText = useIsAccessibilityTextSize();
    const subtitleLines = isAccessibilityText ? ACCESSIBILITY_SUBTITLE_LINES : 1;
    const subtitleText = isAccessibilityText ? subtitle?.replace(' · ', '\n') : subtitle;

    const alignment = isAccessibilityText ? 'items-start' : 'items-center';

    const content = (
        <>
            {left}
            <View className="min-w-0 flex-1 gap-y-xxs">
                <Text
                    className="text-[17px] text-primary"
                    numberOfLines={TITLE_LINES}
                    maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}
                >
                    {title}
                </Text>
                {isAccessibilityText ? <View className="flex-row items-center justify-between gap-x-sm">{trailing}</View> : null}
                {isNotEmptyString(subtitle) ? (
                    <Text
                        className="text-[13px] leading-[18px] text-secondary-foreground"
                        numberOfLines={subtitleLines}
                        maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {subtitleText}
                    </Text>
                ) : null}
            </View>
            {isAccessibilityText ? null : <View className="shrink-0 flex-row items-center gap-x-sm">{trailing}</View>}
        </>
    );

    if (!isPressable) {
        return (
            <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={accessibilityLabel}
                className={cn('min-h-[56px] flex-row gap-x-xl bg-grouped-surface-row px-3xl py-lg', alignment, className)}
                testID={testID}
            >
                {content}
            </View>
        );
    }

    return (
        <HapticPressable
            pressedScale={1}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            className={cn('min-h-[56px] flex-row gap-x-xl bg-grouped-surface-row px-3xl py-lg active:opacity-70', alignment, className)}
            onPress={onPress}
            testID={testID}
        >
            {content}
        </HapticPressable>
    );
};
