import { useAnimatedStyle } from 'react-native-reanimated';

import { MORPHING_SHEET_RADIUS } from '../constant/morphing-sheet-radius.constant';

import { useMorphingSheetBottomRadius } from './use-morphing-sheet-bottom-radius.hook';
import { useMorphingSheetFrame } from './use-morphing-sheet-frame.hook';

import type { MorphingSheetPageRectInterface } from '../interface/morphing-sheet-page-rect.interface';
import type { SharedValue } from 'react-native-reanimated';

export const useMorphingSheetPageRectStyle = (rect: SharedValue<MorphingSheetPageRectInterface>) => {
    const { frameInset, isSquareScreen } = useMorphingSheetFrame();
    const keyboardAwareRadius = useMorphingSheetBottomRadius();

    return useAnimatedStyle(() => {
        const { left, right, top, bottom, opacity } = rect.get();
        const radiusScale = isSquareScreen ? left / frameInset : 1;

        return {
            left,
            right,
            top,
            bottom,
            opacity,
            borderTopLeftRadius: MORPHING_SHEET_RADIUS * radiusScale,
            borderTopRightRadius: MORPHING_SHEET_RADIUS * radiusScale,
            borderBottomLeftRadius: keyboardAwareRadius.get() * radiusScale,
            borderBottomRightRadius: keyboardAwareRadius.get() * radiusScale,
            borderCurve: 'continuous'
        };
    });
};
