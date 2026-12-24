import { useLingui } from '@lingui/react/macro';
import { useEffect } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { isPositiveNumber } from '@rnw-community/shared';

import { EASE_IN_OUT } from '../../../@generic/constant/motion.constant';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { useCategorizeInboxContext } from '../../context/categorize-inbox.context';

const FILL_DURATION = 280;
const FADE_DURATION = 180;

export const CategorizeInboxSessionProgress = () => {
    const { t } = useLingui();
    const reducedMotion = useReducedMotion();
    const { categorizedCount, remainingCount } = useCategorizeInboxContext();

    const total = categorizedCount + remainingCount;
    const progress = isPositiveNumber(total) ? Math.min(Math.max(categorizedCount / total, 0), 1) : 0;
    const visibleOpacity = isPositiveNumber(categorizedCount) ? 1 : 0;
    const scale = useSharedValue(progress);
    const opacity = useSharedValue(visibleOpacity);

    useEffect(() => {
        scale.set(reducedMotion ? progress : withTiming(progress, { duration: FILL_DURATION, easing: EASE_IN_OUT }));
        opacity.set(reducedMotion ? visibleOpacity : withTiming(visibleOpacity, { duration: FADE_DURATION }));
    }, [progress, visibleOpacity, reducedMotion, scale, opacity]);

    const fillStyle = useAnimatedStyle(() => ({
        width: '100%',
        transformOrigin: 'left',
        transform: [{ scaleX: scale.get() }]
    }));
    const trackStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
    const accessibilityValue = { min: 0, max: total, now: categorizedCount };

    if (!isPositiveNumber(total)) {
        return null;
    }

    return (
        <Animated.View
            className="mt-md h-[4px] w-[160px] overflow-hidden rounded-full bg-surface-disc"
            style={trackStyle}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t`Sorted this session`}
            accessibilityValue={accessibilityValue}
        >
            <Animated.View className="absolute inset-y-0 left-0 rounded-full bg-primary" style={fillStyle} />
        </Animated.View>
    );
};
