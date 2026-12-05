import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { ReactNode, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { FocusedInputEvents, KeyboardController, useKeyboardState } from 'react-native-keyboard-controller';

import { Icon } from '../../../@generic/component/icon/icon';
import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly children: ReactNode;
}

export const OnboardingKeyboardControls = ({ children }: Props) => {
    const { t } = useLingui();
    const [inputs, setInputs] = useState({ current: 0, count: 0 });
    const isKeyboardVisible = useKeyboardState(state => state.isVisible);
    const isPreviousDisabled = inputs.current === 0;
    const isNextDisabled = inputs.current >= inputs.count - 1;
    const hasFieldNavigation = inputs.count > 1;

    const previousAccessibilityState = { disabled: isPreviousDisabled };
    const nextAccessibilityState = { disabled: isNextDisabled };
    const handlePreviousPress = () => void KeyboardController.setFocusTo('prev');
    const handleNextPress = () => void KeyboardController.setFocusTo('next');

    useEffect(() => {
        const subscription = FocusedInputEvents.addListener('focusDidSet', setInputs);

        return () => void subscription.remove();
    }, []);

    if (!isKeyboardVisible) {
        return null;
    }

    return (
        <View className="flex-row items-center">
            {hasFieldNavigation ? (
                <View className="flex-row">
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t`Previous field`}
                        accessibilityState={previousAccessibilityState}
                        disabled={isPreviousDisabled}
                        onPress={handlePreviousPress}
                        className={cn(
                            'h-[44px] w-[44px] items-center justify-center active:opacity-60',
                            isPreviousDisabled && 'opacity-40'
                        )}
                    >
                        <Icon icon={UserIconNameEnum.ChevronUp} size={22} className="text-primary" />
                    </Pressable>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t`Next field`}
                        accessibilityState={nextAccessibilityState}
                        disabled={isNextDisabled}
                        onPress={handleNextPress}
                        className={cn('h-[44px] w-[44px] items-center justify-center active:opacity-60', isNextDisabled && 'opacity-40')}
                    >
                        <Icon icon={UserIconNameEnum.ChevronDown} size={22} className="text-primary" />
                    </Pressable>
                </View>
            ) : null}
            <View className="ml-auto">{children}</View>
        </View>
    );
};
