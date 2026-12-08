import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { EASE_OUT } from '../../../@generic/constant/motion.constant';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';

interface Props {
    readonly audioLevel: number;
}

const BAR_MIN_SCALE = 0.25;
const BAR_MAX_SCALE = 1;
const BAR_SCALE_RANGE = BAR_MAX_SCALE - BAR_MIN_SCALE;
const TRACK_DURATION = 90;
const REDUCED_MOTION_LEVEL = 0.5;

const FIRST_BAR_MULTIPLIER = 0.55;
const SECOND_BAR_MULTIPLIER = 1;
const THIRD_BAR_MULTIPLIER = 0.75;
const FOURTH_BAR_MULTIPLIER = 0.45;

export const FinanceChatAudioBars = ({ audioLevel }: Props) => {
    const reducedMotion = useReducedMotion();
    const level = useSharedValue(reducedMotion ? REDUCED_MOTION_LEVEL : 0);
    const targetLevel = reducedMotion ? REDUCED_MOTION_LEVEL : Math.max(0, Math.min(1, audioLevel));

    useEffect(() => {
        level.set(reducedMotion ? REDUCED_MOTION_LEVEL : withTiming(targetLevel, { duration: TRACK_DURATION, easing: EASE_OUT }));
    }, [level, reducedMotion, targetLevel]);

    const firstBarStyle = useAnimatedStyle(() => ({
        transform: [{ scaleY: BAR_MIN_SCALE + Math.min(1, level.get() * FIRST_BAR_MULTIPLIER) * BAR_SCALE_RANGE }]
    }));
    const secondBarStyle = useAnimatedStyle(() => ({
        transform: [{ scaleY: BAR_MIN_SCALE + Math.min(1, level.get() * SECOND_BAR_MULTIPLIER) * BAR_SCALE_RANGE }]
    }));
    const thirdBarStyle = useAnimatedStyle(() => ({
        transform: [{ scaleY: BAR_MIN_SCALE + Math.min(1, level.get() * THIRD_BAR_MULTIPLIER) * BAR_SCALE_RANGE }]
    }));
    const fourthBarStyle = useAnimatedStyle(() => ({
        transform: [{ scaleY: BAR_MIN_SCALE + Math.min(1, level.get() * FOURTH_BAR_MULTIPLIER) * BAR_SCALE_RANGE }]
    }));

    return (
        <View className="h-[16px] flex-row items-center gap-x-[2px]">
            <Animated.View className="h-[16px] w-[3px] rounded-full bg-primary" style={firstBarStyle} />
            <Animated.View className="h-[16px] w-[3px] rounded-full bg-primary" style={secondBarStyle} />
            <Animated.View className="h-[16px] w-[3px] rounded-full bg-primary" style={thirdBarStyle} />
            <Animated.View className="h-[16px] w-[3px] rounded-full bg-primary" style={fourthBarStyle} />
        </View>
    );
};
