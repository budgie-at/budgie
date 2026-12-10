import { View } from 'react-native';
import Animated from 'react-native-reanimated';

import { MOTION_FADE_IN } from '../../constant/motion.constant';
import { useSurfaceSettled } from '../../context/surface-settled.context';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
}

export const SurfaceSettledSlot = ({ children }: Props) => {
    const isSettled = useSurfaceSettled();

    return (
        <View className="flex-1">
            {isSettled ? (
                <Animated.View className="flex-1" entering={MOTION_FADE_IN}>
                    {children}
                </Animated.View>
            ) : null}
        </View>
    );
};
