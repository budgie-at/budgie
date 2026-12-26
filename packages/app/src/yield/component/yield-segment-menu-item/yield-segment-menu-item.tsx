import { UserIconNameEnum } from '@budgie/contracts';
import { Text, View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { useActionsMenuClose } from '../../../@generic/context/actions-menu.context';

import type { SegmentedControlSegmentInterface } from '../../../@generic/interface/segmented-control-segment.interface';

interface Props<T extends string> {
    readonly segment: SegmentedControlSegmentInterface<T>;
    readonly isCurrent: boolean;
    readonly onSelect: (value: T) => void;
}

export const YieldSegmentMenuItem = <T extends string>({ segment, isCurrent, onSelect }: Props<T>) => {
    const closeMenu = useActionsMenuClose();

    const accessibilityState = { selected: isCurrent };

    const handlePress = () => void closeMenu(() => void onSelect(segment.value));

    return (
        <HapticPressable
            pressedScale={1}
            onPress={handlePress}
            className="min-h-[44px] flex-row items-center justify-between gap-x-lg px-xl py-lg active:bg-secondary-background"
            accessibilityRole="menuitem"
            accessibilityState={accessibilityState}
            testID={segment.testID}
        >
            <Text className="shrink text-base font-medium text-primary">{segment.label}</Text>
            {isCurrent ? <Icon icon={UserIconNameEnum.Check} size={20} className="text-primary" /> : <View className="h-[20px] w-[20px]" />}
        </HapticPressable>
    );
};
