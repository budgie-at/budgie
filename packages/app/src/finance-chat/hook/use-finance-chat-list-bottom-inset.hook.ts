import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBottomChromeInset } from '@rnw-community/react-native-screen-chrome';

const KEYBOARD_GAP = 12;
const CONTENT_CLEARANCE = 12;

export const useFinanceChatListBottomInset = (): number => {
    const { chromeHeight } = useBottomChromeInset();
    const { bottom } = useSafeAreaInsets();
    const keyboardHeight = useKeyboardState(state => state.height);
    const keyboardInset = Math.max(0, keyboardHeight + KEYBOARD_GAP - bottom);

    return chromeHeight + keyboardInset + CONTENT_CLEARANCE;
};
