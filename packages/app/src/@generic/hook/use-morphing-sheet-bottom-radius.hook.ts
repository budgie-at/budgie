import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { interpolate, useDerivedValue } from 'react-native-reanimated';

import { MORPHING_SHEET_RADIUS } from '../constant/morphing-sheet-radius.constant';

import { useMorphingSheetFrame } from './use-morphing-sheet-frame.hook';

export const useMorphingSheetBottomRadius = () => {
    const { bottomRadius, isSquareScreen } = useMorphingSheetFrame();
    const { progress } = useReanimatedKeyboardAnimation();
    const keyboardRadius = isSquareScreen ? bottomRadius : MORPHING_SHEET_RADIUS;

    return useDerivedValue(() => interpolate(progress.get(), [0, 1], [bottomRadius, keyboardRadius]));
};
