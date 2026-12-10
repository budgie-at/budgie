import { useEffect } from 'react';
import { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useReducedMotion } from '../use-reduced-motion.hook';

const PULSE_DURATION = 850;
const MIN_OPACITY = 0.42;
const STATIC_OPACITY = 0.7;
const MAX_OPACITY = 1;

export const useSkeletonPulseStyle = () => {
    const reducedMotion = useReducedMotion();
    const opacity = useSharedValue(MAX_OPACITY);

    useEffect(() => {
        opacity.set(
            reducedMotion
                ? STATIC_OPACITY
                : withRepeat(withTiming(MIN_OPACITY, { duration: PULSE_DURATION, easing: Easing.inOut(Easing.sin) }), -1, true)
        );

        return () => void cancelAnimation(opacity);
    }, [opacity, reducedMotion]);

    return useAnimatedStyle(() => ({ opacity: opacity.get() }));
};
