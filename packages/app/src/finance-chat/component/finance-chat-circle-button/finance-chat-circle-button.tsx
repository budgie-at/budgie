import { UserIconNameEnum } from '@budgie/contracts';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly icon: UserIconNameEnum;
    readonly label: string;
    readonly onPress: () => void;
    readonly isFilled?: boolean;
    readonly isDisabled?: boolean;
    readonly testID?: string;
}

export const FinanceChatCircleButton = ({ icon, label, onPress, isFilled = false, isDisabled = false, testID }: Props) => {
    const backgroundClassName = isFilled ? 'bg-primary' : 'bg-surface-disc';
    const accessibilityState = { disabled: isDisabled };
    const iconClassName = isFilled ? 'text-primary-reverse' : 'text-primary';

    return (
        <HapticPressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={accessibilityState}
            className={cn('h-[40px] w-[40px] items-center justify-center rounded-full', backgroundClassName, isDisabled && 'opacity-40')}
            disabled={isDisabled}
            onPress={onPress}
            testID={testID}
        >
            <Icon icon={icon} className={iconClassName} size={20} />
        </HapticPressable>
    );
};
