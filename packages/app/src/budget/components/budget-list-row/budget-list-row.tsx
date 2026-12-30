import { ReactNode } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { cn } from '../../../@generic/utils/cn.util';

import type { UserIconType } from '@budgie/contracts';

interface Props {
    readonly icon: UserIconType;
    readonly testID: string;
    readonly onPress?: () => void;
    readonly children: ReactNode;
}

export const BudgetListRow = ({ icon, testID, onPress, children }: Props) => (
    <HapticPressable
        pressedScale={1}
        className={cn('min-h-[44px] flex-row items-start gap-x-xl py-xs', isDefined(onPress) && 'active:opacity-70')}
        disabled={!isDefined(onPress)}
        testID={testID}
        {...(isDefined(onPress) && { accessibilityRole: 'button' as const, onPress })}
    >
        <GroupedListIcon icon={icon} />
        <View className="flex-1 gap-y-sm pt-md">{children}</View>
    </HapticPressable>
);
