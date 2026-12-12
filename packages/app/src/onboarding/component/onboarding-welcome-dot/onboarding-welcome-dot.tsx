import { View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { HapticPressFeedbackEnum } from '../../../@generic/enum/haptic-press-feedback.enum';
import { OnboardingWelcomeSelector } from '../onboarding-welcome/onboarding-welcome.selector';

interface Props {
    readonly title: string;
    readonly index: number;
    readonly page: number;
    readonly onSelect: (index: number) => void;
}

export const OnboardingWelcomeDot = ({ title, index, page, onSelect }: Props) => {
    const selected = index === page;
    const accessibilityState = { selected };
    const handlePress = () => void onSelect(index);
    const dotClassName = selected ? 'h-[8px] w-[22px] rounded-full bg-primary' : 'size-[8px] rounded-full bg-secondary-foreground/50';

    return (
        <HapticPressable
            testID={OnboardingWelcomeSelector.Page(index)}
            accessibilityRole="tab"
            accessibilityLabel={title}
            accessibilityState={accessibilityState}
            className="size-[44px] items-center justify-center"
            pressFeedback={HapticPressFeedbackEnum.SELECTION}
            onPress={handlePress}
        >
            <View className={dotClassName} />
        </HapticPressable>
    );
};
