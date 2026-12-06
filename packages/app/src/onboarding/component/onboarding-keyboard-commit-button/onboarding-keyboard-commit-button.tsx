import { Text, View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { HapticPressFeedbackEnum } from '../../../@generic/enum/haptic-press-feedback.enum';

interface Props {
    readonly label: string;
    readonly testID: string;
    readonly isLoading: boolean;
    readonly onPress: () => void;
}

const CONTINUOUS_CORNERS = { borderCurve: 'continuous' } as const;

export const OnboardingKeyboardCommitButton = ({ label, testID, isLoading, onPress }: Props) => {
    const accessibilityState = { busy: isLoading };

    return (
        <HapticPressable
            testID={testID}
            onPress={onPress}
            disabled={isLoading}
            pressFeedback={HapticPressFeedbackEnum.COMMIT}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={accessibilityState}
            className="min-h-[44px] justify-center active:opacity-80"
        >
            <View className="min-h-[36px] justify-center rounded-full bg-positive-action px-xl" style={CONTINUOUS_CORNERS}>
                <LoadingContent isLoading={isLoading}>
                    <Text
                        maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                        className="text-positive-action-foreground text-center text-[15px] font-semibold"
                    >
                        {label}
                    </Text>
                </LoadingContent>
            </View>
        </HapticPressable>
    );
};
