import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { BUTTON_PRESSED_SCALE } from '../../../@generic/constant/motion.constant';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { createMenuButtonAccessibility } from '../../utils/create-menu-button-accessibility.util';
import { CreateTransactionMenuSelector } from '../create-transaction-menu/create-transaction-menu.selector';

import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly progress: SharedValue<number>;
    readonly onPress: () => void;
}

const CLOSE_ROTATION = 45;
const ICON_SIZE = 32;
const SETTLED_ICON_SIZE = 26;
const SETTLE_START = 0.4;

export const CreateMenuCloseButton = ({ progress, onPress }: Props) => {
    const { t } = useLingui();
    const isReducedMotion = useReducedMotion();
    const label = t`Close menu`;

    const rotationStyle = useAnimatedStyle(() => {
        const rotation = isReducedMotion ? CLOSE_ROTATION : CLOSE_ROTATION * Math.min(progress.get(), 1);

        return { transform: [{ rotate: `${rotation}deg` }] };
    });

    const primaryStyle = useAnimatedStyle(() => ({
        opacity: isReducedMotion ? 0 : interpolate(progress.get(), [SETTLE_START, 1], [1, 0], Extrapolation.CLAMP)
    }));

    const neutralStyle = useAnimatedStyle(() => ({
        opacity: isReducedMotion ? progress.get() : interpolate(progress.get(), [SETTLE_START, 1], [0, 1], Extrapolation.CLAMP)
    }));

    return (
        <HapticPressable
            pressedScale={BUTTON_PRESSED_SCALE}
            className="h-18 w-18"
            hitSlop={0}
            testID={CreateTransactionMenuSelector.Close}
            {...createMenuButtonAccessibility(label)}
            collapsable={false}
            onPress={onPress}
        >
            <Animated.View className="h-full w-full" style={rotationStyle}>
                <Animated.View className="absolute inset-0 items-center justify-center rounded-full bg-primary" style={primaryStyle}>
                    <Icon className="text-primary-reverse" icon={UserIconNameEnum.Plus} size={ICON_SIZE} />
                </Animated.View>
                <Animated.View
                    className="absolute inset-0 items-center justify-center rounded-full bg-grouped-surface-row dark:bg-surface-disc"
                    style={neutralStyle}
                >
                    <Icon className="text-primary" icon={UserIconNameEnum.Plus} size={SETTLED_ICON_SIZE} />
                </Animated.View>
            </Animated.View>
        </HapticPressable>
    );
};
