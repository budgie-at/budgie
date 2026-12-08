import { UserIconNameEnum } from '@budgie/contracts';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { RecommendedModelBadge } from '../../../ai/component/recommended-model-badge/recommended-model-badge';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { AiLanguageModelEnum } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly model: AiLanguageModelEnum;
    readonly title: string;
    readonly isSelected: boolean;
    readonly isDisabled: boolean;
    readonly disabledReason: string | null;
    readonly onPress: () => void;
    readonly children: ReactNode;
}

export const FinanceChatModelCardFrame = ({ model, title, isSelected, isDisabled, disabledReason, onPress, children }: Props) => {
    const accessibilityState = { checked: isSelected, disabled: isDisabled };
    const borderClassName = isSelected ? 'border-positive-action/50' : 'border-transparent';
    const gapClassName = isDisabled ? 'gap-y-[4px]' : 'gap-y-[8px]';
    const titleClassName = isDisabled ? 'opacity-50' : '';

    return (
        <HapticPressable
            accessibilityRole="radio"
            accessibilityState={accessibilityState}
            className={cn('rounded-[16px] border bg-surface-disc px-[16px] py-[14px]', borderClassName, gapClassName)}
            disabled={isDisabled}
            onPress={onPress}
            testID={FinanceChatSelector.ModelOption(model)}
        >
            <View className="flex-row items-center justify-between">
                <Text
                    className={cn('text-primary text-[17px] font-semibold', titleClassName)}
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                >
                    {title}
                </Text>
                {isSelected ? <Icon icon={UserIconNameEnum.CircleCheck} className="text-positive-action" size={22} /> : null}
            </View>
            <RecommendedModelBadge model={model} />
            {isDisabled ? null : children}
            {isDefined(disabledReason) ? (
                <Text className="text-secondary-foreground text-[14px] leading-[19px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {disabledReason}
                </Text>
            ) : null}
        </HapticPressable>
    );
};
