import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { cn } from '../../../@generic/utils/cn.util';
import { FINANCE_CHAT_CIRCLE_BUTTON_HIT_SLOP } from '../../constant/finance-chat-circle-button-hit-slop.constant';

import type { ReactNode } from 'react';

interface Props {
    readonly label: string;
    readonly onPress: () => void;
    readonly children: ReactNode;
    readonly isFilled?: boolean;
    readonly isDisabled?: boolean;
    readonly testID?: string;
}

export const FinanceChatCircleButton = ({ label, onPress, children, isFilled = false, isDisabled = false, testID }: Props) => {
    const backgroundClassName = isFilled ? 'bg-primary' : 'bg-surface-disc';
    const accessibilityState = { disabled: isDisabled };

    return (
        <HapticPressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={accessibilityState}
            className={cn('h-[40px] w-[40px] items-center justify-center rounded-full', backgroundClassName, isDisabled && 'opacity-40')}
            disabled={isDisabled}
            hitSlop={FINANCE_CHAT_CIRCLE_BUTTON_HIT_SLOP}
            onPress={onPress}
            testID={testID}
        >
            {children}
        </HapticPressable>
    );
};
