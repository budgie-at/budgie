import { UserIconNameEnum } from '@budgie/contracts';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { TestIDPartEnum } from '../../../@generic/enum/test-id-part.enum';
import { cn } from '../../../@generic/utils/cn.util';
import { testID as testIDProps } from '../../../@generic/utils/test-id.util';
import { ThemePreview } from '../theme-preview/theme-preview';

import type { ResolvedThemeInterface } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly title: ReactNode;
    readonly accessibilityLabel: string;
    readonly resolved: ResolvedThemeInterface;
    readonly isSelected: boolean;
    readonly onPress: () => void;
    readonly testID: string;
    readonly trailing?: ReactNode;
}

export const ThemePreviewCard = ({ title, accessibilityLabel, resolved, isSelected, onPress, testID, trailing }: Props) => {
    const { light, dark } = resolved;
    const base = light ?? dark;
    const overlay = isDefined(light) ? dark : null;
    const frameClassName = isSelected ? 'border-default-fill' : 'border-corner';
    const accessibilityState = { selected: isSelected };

    return (
        <View className="w-[48%] gap-y-sm">
            <View className="relative">
                <HapticPressable
                    accessibilityRole="button"
                    accessibilityLabel={accessibilityLabel}
                    accessibilityState={accessibilityState}
                    className={cn('overflow-hidden rounded-3xl border-2', frameClassName)}
                    onPress={onPress}
                    testID={testID}
                >
                    <View className="aspect-[4/5]">
                        {isDefined(base) ? <ThemePreview variables={base} /> : null}
                        {isDefined(overlay) ? (
                            <View className="absolute inset-y-0 right-0 w-1/2 overflow-hidden">
                                <View className="absolute inset-y-0 right-0 w-[200%]">
                                    <ThemePreview variables={overlay} />
                                </View>
                            </View>
                        ) : null}
                    </View>
                </HapticPressable>
                {isSelected ? (
                    <View
                        className="absolute top-md right-md h-[20px] w-[20px] items-center justify-center rounded-full bg-default-fill"
                        pointerEvents="none"
                        {...testIDProps(testID, TestIDPartEnum.SELECTED)}
                    >
                        <Icon icon={UserIconNameEnum.Check} size={12} className="text-default-action-foreground" />
                    </View>
                ) : null}
            </View>
            <View className="flex-row items-center gap-x-xs px-xs">
                <View className="flex-1">{title}</View>
                {trailing}
            </View>
        </View>
    );
};
