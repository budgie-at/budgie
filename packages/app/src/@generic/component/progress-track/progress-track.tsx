import { ClassValue } from 'cn';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { EASE_IN_OUT } from '../../constant/motion.constant';
import { useReducedMotion } from '../../hook/use-reduced-motion.hook';
import { cn } from '../../utils/cn.util';

interface Props {
    readonly percentage: number;
    readonly className?: string;
    readonly fillClassName?: ClassValue;
}

const FILL_DURATION = 280;
const MAX_PERCENTAGE = 100;
const FILL_BASE_STYLE = { width: '100%', transformOrigin: 'left' } as const;

export const ProgressTrack = ({ percentage, className, fillClassName = 'bg-primary' }: Props) => {
    const reducedMotion = useReducedMotion();
    const targetScale = Math.min(Math.max(percentage, 0), MAX_PERCENTAGE) / MAX_PERCENTAGE;
    const scale = useSharedValue(targetScale);

    useEffect(() => {
        scale.set(reducedMotion ? targetScale : withTiming(targetScale, { duration: FILL_DURATION, easing: EASE_IN_OUT }));
    }, [targetScale, reducedMotion, scale]);

    const scaleStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: scale.get() }] }));
    const fillStyle = [FILL_BASE_STYLE, scaleStyle];

    return (
        <View className={cn('overflow-hidden rounded-full bg-secondary-background', className)}>
            <Animated.View className={cn('absolute inset-y-0 left-0 rounded-full', fillClassName)} style={fillStyle} />
        </View>
    );
};
