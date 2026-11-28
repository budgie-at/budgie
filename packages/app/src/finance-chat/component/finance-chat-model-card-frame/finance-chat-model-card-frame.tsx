import { UserIconNameEnum } from '@budgie/contracts';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatRecommendedBadge } from '../finance-chat-recommended-badge/finance-chat-recommended-badge';

import type { FinanceChatModelEnum } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly model: FinanceChatModelEnum;
    readonly title: string;
    readonly isSelected: boolean;
    readonly isDisabled: boolean;
    readonly disabledReason: string | null;
    readonly onPress: () => void;
    readonly children: ReactNode;
}

export const FinanceChatModelCardFrame = ({ model, title, isSelected, isDisabled, disabledReason, onPress, children }: Props) => {
    const accessibilityState = { checked: isSelected, disabled: isDisabled };
    const borderClassName = isSelected ? 'border-primary' : 'border-transparent';

    return (
        <HapticPressable
            accessibilityRole="radio"
            accessibilityState={accessibilityState}
            className={cn(
                'gap-y-[8px] rounded-[16px] border-2 bg-surface-disc px-[16px] py-[14px]',
                borderClassName,
                isDisabled && 'opacity-50'
            )}
            disabled={isDisabled}
            onPress={onPress}
            testID={FinanceChatSelector.ModelOption(model)}
        >
            <View className="flex-row items-center justify-between">
                <Text className="text-primary text-[17px] font-semibold" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {title}
                </Text>
                {isSelected ? <Icon icon={UserIconNameEnum.CircleCheck} className="text-primary" size={22} /> : null}
            </View>
            <FinanceChatRecommendedBadge model={model} />
            {children}
            {isDefined(disabledReason) ? (
                <Text className="text-primary text-[13px] font-medium" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {disabledReason}
                </Text>
            ) : null}
        </HapticPressable>
    );
};
