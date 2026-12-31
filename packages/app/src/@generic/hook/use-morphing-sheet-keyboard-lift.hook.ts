import { useKeyboardHandler } from 'react-native-keyboard-controller';
import { Easing, ReduceMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useReducedMotion } from './use-reduced-motion.hook';

const CLOSE_EASING = Easing.out(Easing.poly(4));

export const useMorphingSheetKeyboardLift = () => {
    const isOwnKeyboard = useSharedValue(false);
    const lift = useSharedValue(0);
    const reportedHeight = useSharedValue(0);
    const isSnapped = useSharedValue(false);
    const isReducedMotion = useReducedMotion();

    const follow = (height: number, nextLift: number, duration: number) => {
        'worklet';

        if (isOwnKeyboard.get()) {
            if (height === 0) {
                lift.set(withTiming(0, { duration, easing: CLOSE_EASING, reduceMotion: ReduceMotion.Never }));
            } else {
                lift.set(nextLift);
            }
        }

        reportedHeight.set(height);
    };

    useKeyboardHandler({
        onStart: event => {
            'worklet';

            isSnapped.set(isReducedMotion && event.height > 0);

            if (event.height > 0) {
                isOwnKeyboard.set(true);
            }

            if (isSnapped.get()) {
                follow(event.height, event.height, event.duration);
            }
        },
        onMove: event => {
            'worklet';

            if (!isSnapped.get()) {
                follow(event.height, Math.min(event.height, (reportedHeight.get() + event.height) / 2), event.duration);
            }
        },
        onInteractive: event => {
            'worklet';

            if (isOwnKeyboard.get()) {
                lift.set(event.height);
            }

            reportedHeight.set(event.height);
        },
        onEnd: event => {
            'worklet';

            follow(event.height, event.height, event.duration);

            if (event.height === 0) {
                isOwnKeyboard.set(false);
            }
        }
    });

    return lift;
};
