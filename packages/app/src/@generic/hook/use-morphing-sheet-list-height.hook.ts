import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useKeyboardHandler } from 'react-native-keyboard-controller';
import { scheduleOnRN } from 'react-native-worklets';

import { MORPHING_SHEET_GAP } from '../constant/morphing-sheet-gap.constant';
import { MORPHING_SHEET_KEYBOARD_TOP_CLEARANCE } from '../constant/morphing-sheet-keyboard.constant';

import { useIsAccessibilityTextSize } from './use-is-accessibility-text-size.hook';
import { useMorphingSheetFrame } from './use-morphing-sheet-frame.hook';

export const useMorphingSheetListHeight = (ratio: number) => {
    const { height: windowHeight } = useWindowDimensions();
    const { frameHeight } = useMorphingSheetFrame();
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const isAccessibilityTextSize = useIsAccessibilityTextSize();

    const shrinkKeyboardHeight = (nextHeight: number) => void setKeyboardHeight(height => Math.min(height, nextHeight));

    useKeyboardHandler({
        onStart: event => {
            'worklet';

            scheduleOnRN(shrinkKeyboardHeight, event.height);
        },
        onEnd: event => {
            'worklet';

            scheduleOnRN(setKeyboardHeight, event.height);
        }
    });

    const ratioHeight = isAccessibilityTextSize ? frameHeight : windowHeight * ratio;
    const aboveKeyboardHeight = frameHeight + MORPHING_SHEET_KEYBOARD_TOP_CLEARANCE - MORPHING_SHEET_GAP - keyboardHeight;

    return { height: Math.min(ratioHeight, frameHeight - MORPHING_SHEET_GAP, aboveKeyboardHeight) };
};
