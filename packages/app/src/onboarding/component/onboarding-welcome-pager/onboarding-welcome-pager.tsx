import { Children, ReactNode, useRef, useState } from 'react';
import { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView, View } from 'react-native';

import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { OnboardingStepFooter } from '../onboarding-step-footer/onboarding-step-footer';
import { OnboardingWelcomeActions } from '../onboarding-welcome-actions/onboarding-welcome-actions';
import { OnboardingWelcomeDot } from '../onboarding-welcome-dot/onboarding-welcome-dot';

interface Props {
    readonly titles: readonly string[];
    readonly children: ReactNode;
}

export const OnboardingWelcomePager = ({ titles, children }: Props) => {
    const reducedMotion = useReducedMotion();
    const pager = useRef<ScrollView>(null);
    const [page, setPage] = useState(0);
    const [width, setWidth] = useState(0);
    const pageStyle = { width };
    const handleLayout = (event: LayoutChangeEvent) => void setWidth(event.nativeEvent.layout.width);
    const handleResize = () => void pager.current?.scrollTo({ x: width * page, animated: false });
    const handleSwipe = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        setPage(Math.round(nativeEvent.contentOffset.x / nativeEvent.layoutMeasurement.width));
    };
    const handleSelect = (index: number) => {
        setPage(index);
        pager.current?.scrollTo({ x: width * index, animated: !reducedMotion });
    };

    return (
        <>
            <View className="flex-1 pt-safe" onLayout={handleLayout}>
                <ScrollView
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    ref={pager}
                    onMomentumScrollEnd={handleSwipe}
                    onContentSizeChange={handleResize}
                >
                    {Children.map(children, (child, index) => (
                        <View style={pageStyle} aria-hidden={index !== page}>
                            {child}
                        </View>
                    ))}
                </ScrollView>
            </View>
            <OnboardingStepFooter>
                <View className="flex-row justify-center">
                    {titles.map((title, index) => (
                        <OnboardingWelcomeDot key={title} title={title} index={index} page={page} onSelect={handleSelect} />
                    ))}
                </View>
                <OnboardingWelcomeActions />
            </OnboardingStepFooter>
        </>
    );
};
