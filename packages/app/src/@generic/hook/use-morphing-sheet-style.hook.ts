import { Extrapolation, interpolate, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';

import { MORPHING_SHEET_GAP } from '../constant/morphing-sheet-gap.constant';
import { MORPHING_SHEET_KEYBOARD_TOP_CLEARANCE } from '../constant/morphing-sheet-keyboard.constant';
import { MORPHING_SHEET_RADIUS } from '../constant/morphing-sheet-radius.constant';

import { useMorphingSheetBottomRadius } from './use-morphing-sheet-bottom-radius.hook';
import { useReducedMotion } from './use-reduced-motion.hook';

import type { useMorphingSheetMotion } from './use-morphing-sheet-motion.hook';
import type { SharedValue } from 'react-native-reanimated';

export const useMorphingSheetStyle = (
    motion: Pick<ReturnType<typeof useMorphingSheetMotion>, 'translateY' | 'visibleHeight' | 'pageProgress' | 'isDragging' | 'frame'>,
    keyboardLift: SharedValue<number>
) => {
    const { translateY, visibleHeight, pageProgress, isDragging, frame } = motion;
    const { frameHeight, frameInset } = frame;
    const isReducedMotion = useReducedMotion();
    const keyboardAwareRadius = useMorphingSheetBottomRadius();

    const frameStaticStyle = {
        bottom: MORPHING_SHEET_GAP,
        left: frameInset,
        right: frameInset,
        height: frameHeight,
        borderCurve: 'continuous'
    } as const;

    const presence = useDerivedValue(() =>
        interpolate(translateY.get(), [0, Math.max(visibleHeight.get() + MORPHING_SHEET_GAP, 1)], [1, 0], Extrapolation.CLAMP)
    );

    const heightLimit = frameHeight + MORPHING_SHEET_KEYBOARD_TOP_CLEARANCE - MORPHING_SHEET_GAP;
    const displayedHeight = useDerivedValue(() => Math.min(visibleHeight.get(), heightLimit - keyboardLift.get()));
    const edgeOffset = useDerivedValue(() => displayedHeight.get() - visibleHeight.get());

    const frameAnimatedStyle = useAnimatedStyle(() => {
        const progress = pageProgress.get();
        const isOffsetFollowed = !isReducedMotion || isDragging.get();

        return {
            borderBottomLeftRadius: keyboardAwareRadius.get(),
            borderBottomRightRadius: keyboardAwareRadius.get(),
            opacity: (isReducedMotion && !isDragging.get() ? presence.get() : 1) * (1 - progress * progress * (3 - 2 * progress)),
            transform: [{ translateY: (isOffsetFollowed ? translateY.get() : 0) - keyboardLift.get() }]
        };
    });

    const cardStyle = useAnimatedStyle(() => ({
        height: frameHeight,
        borderTopLeftRadius: MORPHING_SHEET_RADIUS,
        borderTopRightRadius: MORPHING_SHEET_RADIUS,
        borderCurve: 'continuous',
        overflow: 'hidden',
        transform: [{ translateY: frameHeight - displayedHeight.get() }]
    }));

    return { frameStyle: [frameStaticStyle, frameAnimatedStyle], cardStyle, presence, edgeOffset };
};
