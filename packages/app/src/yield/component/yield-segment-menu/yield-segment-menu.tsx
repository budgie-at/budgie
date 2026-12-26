import { UserIconNameEnum } from '@budgie/contracts';
import { Text, View } from 'react-native';

import { ActionsMenu } from '../../../@generic/component/actions-menu/actions-menu';
import { Icon } from '../../../@generic/component/icon/icon';
import { cn } from '../../../@generic/utils/cn.util';
import { YieldSegmentMenuItem } from '../yield-segment-menu-item/yield-segment-menu-item';

import type { SegmentedControlSegmentInterface } from '../../../@generic/interface/segmented-control-segment.interface';

interface Props<T extends string> {
    readonly segments: readonly SegmentedControlSegmentInterface<T>[];
    readonly value: T;
    readonly currentLabel: string;
    readonly accessibilityLabel: string;
    readonly triggerTestID: string;
    readonly triggerClassName?: string;
    readonly onChange: (value: T) => void;
}

const MENU_MAX_FONT_SIZE_MULTIPLIER = 1.4;

export const YieldSegmentMenu = <T extends string>(props: Props<T>) => {
    const { segments, value, currentLabel, accessibilityLabel, triggerTestID, triggerClassName, onChange } = props;

    return (
        <View className="items-start">
            <ActionsMenu
                accessibilityLabel={accessibilityLabel}
                triggerTestID={triggerTestID}
                triggerSize={44}
                triggerClassName={cn(
                    'min-h-[44px] items-center justify-center rounded-full bg-grouped-surface-row px-3xl',
                    triggerClassName
                )}
                trigger={
                    <View className="flex-row items-center gap-x-xs">
                        <Text className="text-md font-semibold text-primary" maxFontSizeMultiplier={MENU_MAX_FONT_SIZE_MULTIPLIER}>
                            {currentLabel}
                        </Text>
                        <Icon icon={UserIconNameEnum.ChevronDown} size={16} className="text-secondary-foreground" />
                    </View>
                }
            >
                {segments.map(segment => (
                    <YieldSegmentMenuItem key={segment.value} segment={segment} isCurrent={segment.value === value} onSelect={onChange} />
                ))}
            </ActionsMenu>
        </View>
    );
};
