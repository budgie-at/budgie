import { use, useEffect } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ThemeEditorContext } from '../context/theme-editor.context';
import { sliderRatio } from '../utils/slider-ratio.util';
import { snapSliderValue } from '../utils/snap-slider-value.util';

import type { ThemeScaleSliderConfigInterface } from '../interface/theme-scale-slider-config.interface';
import type { LayoutChangeEvent } from 'react-native';

const THUMB_SIZE = 28;
const SETTLE_DURATION = 120;
const ACTIVE_OFFSET_X = 4;
const FAIL_OFFSET_Y = 12;

export const useThemeScaleSlider = ({ key, minimum, maximum, step }: ThemeScaleSliderConfigInterface) => {
    const { palette, preview, commit } = use(ThemeEditorContext);
    const value = palette.scales[key];
    const trackWidth = useSharedValue(0);
    const progress = useSharedValue(Math.min(1, Math.max(0, sliderRatio(value, minimum, maximum))));
    const lastValue = useSharedValue(value);
    const baseValue = useSharedValue(value);
    const isDragging = useSharedValue(false);

    useEffect(() => {
        if (!isDragging.get()) {
            progress.set(Math.min(1, Math.max(0, sliderRatio(value, minimum, maximum))));
            lastValue.set(value);
        }
    }, [value, minimum, maximum, progress, lastValue, isDragging]);

    const handleChange = (next: number) => {
        preview({ scales: { [key]: next } });
    };

    const handleCommit = (next: number) => {
        commit({ scales: { [key]: next } });
    };

    const gesture = Gesture.Pan()
        .activeOffsetX([-ACTIVE_OFFSET_X, ACTIVE_OFFSET_X])
        .failOffsetY([-FAIL_OFFSET_Y, FAIL_OFFSET_Y])
        .onBegin(() => {
            isDragging.set(true);
            baseValue.set(lastValue.get());
        })
        .onUpdate(({ x }) => {
            if (trackWidth.get() <= 0) {
                return;
            }

            const ratio = Math.min(1, Math.max(0, x / trackWidth.get()));
            const next = snapSliderValue(ratio, minimum, maximum, step);

            progress.set(ratio);

            if (next !== lastValue.get()) {
                lastValue.set(next);
                scheduleOnRN(handleChange, next);
            }
        })
        .onFinalize(() => {
            isDragging.set(false);
            progress.set(withTiming(sliderRatio(lastValue.get(), minimum, maximum), { duration: SETTLE_DURATION }));

            if (lastValue.get() !== baseValue.get()) {
                scheduleOnRN(handleCommit, lastValue.get());
            }
        });

    const fillStyle = useAnimatedStyle(() => ({ width: progress.get() * trackWidth.get() }));
    const thumbStyle = useAnimatedStyle(() => ({
        width: THUMB_SIZE,
        height: THUMB_SIZE,
        transform: [{ translateX: progress.get() * trackWidth.get() - THUMB_SIZE / 2 }, { translateY: -THUMB_SIZE / 2 }]
    }));

    const handleLayout = (event: LayoutChangeEvent) => {
        trackWidth.set(event.nativeEvent.layout.width);
    };

    return {
        value,
        gesture,
        fillStyle,
        thumbStyle,
        handleLayout,
        handleStep: (direction: number) => {
            handleCommit(snapSliderValue(sliderRatio(value + direction * step, minimum, maximum), minimum, maximum, step));
        }
    };
};
