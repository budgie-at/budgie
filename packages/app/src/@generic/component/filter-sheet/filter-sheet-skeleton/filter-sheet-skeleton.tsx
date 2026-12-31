import { View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useSkeletonPulseStyle } from '../../../hook/use-skeleton-pulse-style/use-skeleton-pulse-style.hook';

const ROW_KEYS = ['first', 'second', 'third', 'fourth'];

export const FilterSheetSkeleton = () => {
    const pulseStyle = useSkeletonPulseStyle();

    return (
        <Animated.View style={pulseStyle} className="gap-y-sm" pointerEvents="none">
            {ROW_KEYS.map(rowKey => (
                <View className="h-[64px] rounded-3xl border border-secondary-corner/50 bg-secondary-background" key={rowKey} />
            ))}
        </Animated.View>
    );
};
