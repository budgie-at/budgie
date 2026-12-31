import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isPositiveNumber } from '@rnw-community/shared';

import { MORPHING_SHEET_GAP } from '../constant/morphing-sheet-gap.constant';
import { MORPHING_SHEET_RADIUS } from '../constant/morphing-sheet-radius.constant';

const MORPHING_SHEET_MAX_WIDTH = 560;
const DEVICE_CORNER_RADIUS = 46;
const SQUARE_SCREEN_CORNER_RADIUS = 20;
const TOP_MARGIN = 24;

export const useMorphingSheetFrame = () => {
    const { bottom, top } = useSafeAreaInsets();
    const { height: windowHeight, width: windowWidth } = useWindowDimensions();
    const frameWidth = Math.min(windowWidth - MORPHING_SHEET_GAP * 2, MORPHING_SHEET_MAX_WIDTH);

    const isSquareScreen = !isPositiveNumber(bottom);
    const roundedScreenRadius = frameWidth === MORPHING_SHEET_MAX_WIDTH ? MORPHING_SHEET_RADIUS : DEVICE_CORNER_RADIUS;

    return {
        bottomRadius: isSquareScreen ? SQUARE_SCREEN_CORNER_RADIUS : roundedScreenRadius,
        isSquareScreen,
        frameWidth,
        frameHeight: windowHeight - top - TOP_MARGIN,
        frameInset: (windowWidth - frameWidth) / 2
    };
};
