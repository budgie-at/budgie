import { useEffect, useEffectEvent } from 'react';
import { TextInput, View } from 'react-native';
import { KeyboardController, KeyboardEvents } from 'react-native-keyboard-controller';
import Animated, { useAnimatedRef, useScrollOffset } from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { useReducedMotion } from '../../hook/use-reduced-motion.hook';
import { useSheetBottomInset } from '../../hook/use-sheet-bottom-inset.hook';
import { SelectorScrollEdge } from '../selector-scroll-edge/selector-scroll-edge';

import type { ReactNode } from 'react';
import type { ScrollView, ScrollViewProps } from 'react-native';

interface Props extends Pick<ScrollViewProps, 'bounces' | 'testID'> {
    readonly className: string;
    readonly contentContainerClassName?: string;
    readonly children: ReactNode;
}

const INPUT_FADE_CLEARANCE = 36;

export const SheetScrollView = ({ children, ...scrollViewProps }: Props) => {
    const scrollRef = useAnimatedRef<ScrollView>();
    const scrollOffset = useScrollOffset(scrollRef);
    const isReducedMotion = useReducedMotion();
    const spacerStyle = { height: useSheetBottomInset() };

    const handleReveal = () => {
        const scrollView = scrollRef.current;
        const content = scrollView?.getInnerViewRef();
        const input = TextInput.State.currentlyFocusedInput();

        if (KeyboardController.isVisible() && isDefined(scrollView) && isDefined(content) && isDefined(input)) {
            scrollView.getNativeScrollRef()?.measure((_x, _y, _width, viewportHeight) => {
                input.measureLayout(content, (_left, top, _inputWidth, inputHeight) => {
                    const offset = top + inputHeight + INPUT_FADE_CLEARANCE - viewportHeight;

                    if (offset > scrollOffset.get()) {
                        scrollView.scrollTo({ y: offset, animated: !isReducedMotion });
                    }
                });
            });
        }
    };
    const handleKeyboardShown = useEffectEvent(handleReveal);

    useEffect(() => {
        const subscription = KeyboardEvents.addListener('keyboardDidShow', () => {
            handleKeyboardShown();
        });

        return () => {
            subscription.remove();
        };
    }, []);

    return (
        <>
            <Animated.ScrollView
                {...scrollViewProps}
                ref={scrollRef}
                onLayout={handleReveal}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                {children}
                <View style={spacerStyle} />
            </Animated.ScrollView>
            <SelectorScrollEdge scrollOffset={scrollOffset} />
        </>
    );
};
