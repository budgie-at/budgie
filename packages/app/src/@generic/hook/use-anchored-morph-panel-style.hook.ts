import { useWindowDimensions } from 'react-native';
import { Extrapolation, interpolate, interpolateColor, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useResolveClassNames } from 'uniwind';

import { isDefined, isString } from '@rnw-community/shared';

import { MORPHING_SHEET_GAP } from '../constant/morphing-sheet-gap.constant';
import { MORPHING_SHEET_SELECTOR_HEIGHT_RATIO } from '../constant/morphing-sheet-height-ratio.constant';
import { MORPHING_SHEET_RADIUS } from '../constant/morphing-sheet-radius.constant';

import { useMorphingSheetBottomRadius } from './use-morphing-sheet-bottom-radius.hook';
import { useMorphingSheetFrame } from './use-morphing-sheet-frame.hook';
import { useMorphingSheetKeyboardLift } from './use-morphing-sheet-keyboard-lift.hook';
import { useMorphingSheetListHeight } from './use-morphing-sheet-list-height.hook';
import { useReducedMotion } from './use-reduced-motion.hook';

import type { AnchoredMorphOriginInterface } from '../interface/anchored-morph-origin.interface';
import type { SharedValue } from 'react-native-reanimated';

const GHOST_FADE_END = 0.35;
const CONTENT_FADE_START = 0.15;
const CONTENT_FADE_END = 0.6;
const PROGRESS_RANGE = [0, 1];
const GHOST_FADE_RANGE = [0, GHOST_FADE_END];
const CONTENT_FADE_RANGE = [CONTENT_FADE_START, CONTENT_FADE_END];

export const useAnchoredMorphPanelStyle = (
    progress: SharedValue<number>,
    settledKeyboardHeight: SharedValue<number>,
    contentHeight: SharedValue<number> | null,
    origin: AnchoredMorphOriginInterface
) => {
    const fitsContent = isDefined(contentHeight);
    const { height: windowHeight } = useWindowDimensions();
    const { top } = useSafeAreaInsets();
    const { frameInset: panelLeft, frameWidth: panelWidth } = useMorphingSheetFrame();
    const { height: maxFillHeight } = useMorphingSheetListHeight(MORPHING_SHEET_SELECTOR_HEIGHT_RATIO);
    const keyboardAwareRadius = useMorphingSheetBottomRadius();
    const isReducedMotion = useReducedMotion();
    const keyboardLift = useMorphingSheetKeyboardLift();
    const { backgroundColor } = useResolveClassNames('bg-sheet-surface');

    const topInset = top + MORPHING_SHEET_GAP;
    const sheetColor = isString(backgroundColor) ? backgroundColor : origin.color;

    const panelStyle = useAnimatedStyle(() => {
        const current = progress.get();
        const panelBottom = windowHeight - keyboardLift.get() - MORPHING_SHEET_GAP;
        const measuredHeight = contentHeight?.get() ?? 0;
        const isMeasured = measuredHeight > 0;
        const targetHeight = Math.min(isMeasured ? measuredHeight : maxFillHeight, panelBottom - topInset);
        const targetTop = panelBottom - targetHeight;

        if (isReducedMotion) {
            return {
                left: panelLeft,
                top: targetTop,
                width: panelWidth,
                height: targetHeight,
                borderTopLeftRadius: MORPHING_SHEET_RADIUS,
                borderTopRightRadius: MORPHING_SHEET_RADIUS,
                borderBottomLeftRadius: keyboardAwareRadius.get(),
                borderBottomRightRadius: keyboardAwareRadius.get(),
                borderCurve: 'continuous',
                backgroundColor: sheetColor,
                opacity: current
            };
        }

        return {
            left: interpolate(current, PROGRESS_RANGE, [origin.rect.x, panelLeft], Extrapolation.CLAMP),
            top: interpolate(current, PROGRESS_RANGE, [origin.rect.y, targetTop], Extrapolation.CLAMP),
            width: interpolate(current, PROGRESS_RANGE, [origin.rect.width, panelWidth], Extrapolation.CLAMP),
            height: interpolate(current, PROGRESS_RANGE, [origin.rect.height, targetHeight], Extrapolation.CLAMP),
            borderTopLeftRadius: interpolate(current, PROGRESS_RANGE, [origin.radii.topLeft, MORPHING_SHEET_RADIUS], Extrapolation.CLAMP),
            borderTopRightRadius: interpolate(current, PROGRESS_RANGE, [origin.radii.topRight, MORPHING_SHEET_RADIUS], Extrapolation.CLAMP),
            borderBottomLeftRadius: interpolate(
                current,
                PROGRESS_RANGE,
                [origin.radii.bottomLeft, keyboardAwareRadius.get()],
                Extrapolation.CLAMP
            ),
            borderBottomRightRadius: interpolate(
                current,
                PROGRESS_RANGE,
                [origin.radii.bottomRight, keyboardAwareRadius.get()],
                Extrapolation.CLAMP
            ),
            borderCurve: 'continuous',
            backgroundColor: interpolateColor(current, PROGRESS_RANGE, [origin.color, sheetColor])
        };
    });

    const ghostStyle = useAnimatedStyle(() => ({
        width: origin.rect.width,
        height: origin.rect.height,
        opacity: isReducedMotion ? 0 : interpolate(progress.get(), GHOST_FADE_RANGE, [1, 0], Extrapolation.CLAMP)
    }));

    const contentStyle = useAnimatedStyle(() => {
        const keyboardInset = Math.max(settledKeyboardHeight.get(), keyboardLift.get());

        return {
            width: panelWidth,
            height: fitsContent ? void 0 : Math.min(maxFillHeight, windowHeight - topInset - keyboardInset - MORPHING_SHEET_GAP),
            opacity: interpolate(progress.get(), CONTENT_FADE_RANGE, PROGRESS_RANGE, Extrapolation.CLAMP)
        };
    });

    return { panelStyle, ghostStyle, contentStyle };
};
