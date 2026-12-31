import { useIsFocused } from 'expo-router';
import { KeyboardStickyView, useKeyboardState } from 'react-native-keyboard-controller';

import { MOTION_FAST_DURATION } from '../../constant/motion.constant';

import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof KeyboardStickyView>;

export const PageKeyboardStickyView = ({ style, ...props }: Props) => {
    const isFocused = useIsFocused();
    const isKeyboardOpen = useKeyboardState(state => state.isVisible);
    const coveredStyle = {
        opacity: !isFocused && isKeyboardOpen ? 0 : 1,
        transitionProperty: 'opacity',
        transitionDuration: MOTION_FAST_DURATION
    } as const;

    const styles = [style, coveredStyle];

    return <KeyboardStickyView {...props} style={styles} />;
};
