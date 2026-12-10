import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useThemeScaleSlider } from '../../hook/use-theme-scale-slider.hook';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

import type { ThemeScaleSliderConfigInterface } from '../../interface/theme-scale-slider-config.interface';
import type { AccessibilityActionEvent } from 'react-native';

interface Props {
    readonly config: ThemeScaleSliderConfigInterface;
}

const ACCESSIBILITY_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }] as const;

export const ThemeEditorScaleSlider = ({ config }: Props) => {
    const { t } = useLingui();
    const { value, gesture, fillStyle, thumbStyle, handleLayout, handleStep } = useThemeScaleSlider(config);

    const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
        handleStep(event.nativeEvent.actionName === 'increment' ? 1 : -1);
    };

    const title = t(config.title);
    const percentLabel = `${Math.round(value * 100)}%`;
    const accessibilityValue = { text: percentLabel };

    return (
        <View className="gap-y-md px-3xl py-lg">
            <View className="flex-row items-center justify-between">
                <Text className="text-md font-medium text-primary" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {title}
                </Text>
                <Text className="text-md text-secondary-foreground" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {percentLabel}
                </Text>
            </View>
            <GestureDetector gesture={gesture}>
                <Animated.View
                    onLayout={handleLayout}
                    accessible
                    accessibilityRole="adjustable"
                    accessibilityLabel={title}
                    accessibilityValue={accessibilityValue}
                    accessibilityActions={ACCESSIBILITY_ACTIONS}
                    onAccessibilityAction={handleAccessibilityAction}
                    className="h-[44px] justify-center"
                    testID={ThemeEditorSelector.ScaleSlider(config.key)}
                >
                    <View className="h-[6px] overflow-hidden rounded-full bg-surface-fill">
                        <Animated.View className="h-full bg-default-fill" style={fillStyle} />
                    </View>
                    <Animated.View
                        className="absolute top-[8px] left-0 size-[28px] rounded-full border border-corner bg-surface"
                        style={thumbStyle}
                    />
                </Animated.View>
            </GestureDetector>
            <View className="flex-row justify-between">
                <Text className="text-xs text-secondary-foreground" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {t(config.lowCaption)}
                </Text>
                <Text className="text-xs text-secondary-foreground" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {t(config.highCaption)}
                </Text>
            </View>
        </View>
    );
};
