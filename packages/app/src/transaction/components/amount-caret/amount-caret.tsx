import { useEffect } from 'react';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withSequence,
    withTiming
} from 'react-native-reanimated';

import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';

interface Props {
    readonly height: number;
}

const BLINK_STEP_MS = 500;
const MIN_OPACITY = 0.25;
const BLINK_EASING = Easing.inOut(Easing.sin);

export const AmountCaret = ({ height }: Props) => {
    const isReducedMotion = useReducedMotion();
    const opacity = useSharedValue(1);
    const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.get(), height }));

    useEffect(() => {
        if (isReducedMotion) {
            cancelAnimation(opacity);
            opacity.set(1);
        } else {
            opacity.set(
                withRepeat(
                    withSequence(
                        withTiming(MIN_OPACITY, { duration: BLINK_STEP_MS, easing: BLINK_EASING }),
                        withTiming(1, { duration: BLINK_STEP_MS, easing: BLINK_EASING })
                    ),
                    -1
                )
            );
        }

        return () => void cancelAnimation(opacity);
    }, [isReducedMotion, opacity]);

    return <Animated.View pointerEvents="none" className="w-[2px] rounded-full bg-primary" style={animatedStyle} />;
};
